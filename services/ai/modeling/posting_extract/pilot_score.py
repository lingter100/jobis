"""사전 고정된 agent reference의 잠정 내용 점수. 근거 검증 점수와 혼합하지 않는다."""
import argparse
import json
import math
import re
import statistics
from collections import Counter
from pathlib import Path


def normalize(value):
    return re.sub(r'[^a-z0-9가-힣]', '', str(value).lower())


def match_alias(value, expected):
    value = normalize(value)
    return all(any(normalize(alias) in value for alias in group.split('/')) for group in expected.split('&'))


def field_facts(label, field):
    if not isinstance(label, dict):
        return []
    if field == 'company_name':
        return [label.get(field)]
    if field == 'end':
        return [label.get('end', {}).get('raw')]
    return [job.get(field) for job in label.get('jobs', []) if isinstance(job, dict)]


def deadline_matches(label, value, expected):
    precision = label.get('end', {}).get('precision')
    if expected == '채용시':
        return precision == 'until_filled' and bool(re.search(r'채용|선발', str(value)))
    numbers = [int(n) for n in re.findall(r'\d+', expected)]
    raw = str(value)
    if len(numbers) == 4 and re.search(r'20\d\d', raw):
        return False  # 연도 없는 마감일에 연도를 추가할 수 없음
    date_parts, hour, minute = numbers[:-2], numbers[-2], numbers[-1]
    date_pattern = r'\D{0,5}'.join(r'0?' + str(n) if n < 10 else str(n) for n in date_parts)
    date_match = re.search(r'(?<!\d)' + date_pattern + r'(?!\d)', raw)
    if not date_match or precision != 'datetime':
        return False
    tail = raw[date_match.end():]
    if minute == 0:
        time_pattern = rf'(?<!\d){hour}(?:\s*:\s*00|\s*시(?:\s*00분)?)(?!\d)'
    else:
        time_pattern = rf'(?<!\d){hour}\s*(?::|시)\s*{minute}(?:분)?(?!\d)'
    return bool(re.search(time_pattern, tail))


def score_field(label, field, expected):
    if expected == '~':
        return None
    facts = field_facts(label, field)
    if not facts or any(not isinstance(f, dict) for f in facts):
        return False
    if expected in ('?', '!'):
        state = 'unknown' if expected == '?' else 'conflicting'
        return all(f.get('state') == state and f.get('value') is None for f in facts)
    known = [f for f in facts if f.get('state') == 'known' and f.get('value') is not None]
    if not known:
        return False
    if field == 'end':
        return deadline_matches(label, known[0]['value'], expected)
    if field == 'headcount':
        return {f['value'] for f in known} == {int(expected)}
    if field == 'career_level':
        allowed = {normalize(x) for x in expected.split('/')}
        return any(normalize(f['value']) in allowed for f in known)
    value = ' | '.join(str(f['value']) for f in known)
    return match_alias(value, expected)


def percent(part, total):
    return round(100 * part / total, 2) if total else None


def latency(records):
    values = sorted(r['inference_seconds'] for r in records if 'inference_seconds' in r)
    if not values:
        return {}
    return {'count': len(values), 'total_seconds': round(sum(values), 3),
            'mean_seconds': round(statistics.mean(values), 3),
            'median_seconds': round(statistics.median(values), 3),
            'p95_seconds_nearest_rank': round(values[math.ceil(len(values) * .95) - 1], 3),
            'documents_per_minute': round(60 * len(values) / sum(values), 3),
            'output_tokens_per_second_including_prefill': round(sum(r.get('output_tokens', 0) for r in records) / sum(values), 3)}


def score(root, size):
    reference = json.loads((root / 'reference-v1.json').read_text(encoding='utf-8'))
    outputs = [json.loads(x) for x in (root / size / 'outputs.jsonl').read_text(encoding='utf-8').splitlines()]
    by_id = {r['id']: r for r in outputs}
    details, known, uncertain, by_mode, by_field = [], Counter(), Counter(), {}, {}
    question_tp = question_pred = question_expected = 0
    for row in reference['records']:
        output = by_id.get(row['id'], {})
        label = output.get('parsed')
        scores = {}
        for field, expected in row['reference'].items():
            result = score_field(label, field, expected)
            scores[field] = {'expected': expected, 'actual': field_facts(label, field), 'correct': result}
            if result is not None:
                bucket = uncertain if expected in ('?', '!') else known
                bucket['total'] += 1
                bucket['correct'] += int(result)
                mode = by_mode.setdefault(row['mode'], Counter())
                mode['total'] += 1
                mode['correct'] += int(result)
                breakdown = by_field.setdefault(field, Counter())
                breakdown['total'] += 1
                breakdown['correct'] += int(result)
                if expected not in ('?', '!'):
                    breakdown['known_total'] += 1
                    breakdown['known_correct'] += int(result)
        wanted = {normalize(q) for q in row['questions']}
        predicted = {normalize(q.get('text', {}).get('value')) for q in (label or {}).get('questions', {}).get('items', [])
                     if q.get('text', {}).get('value') is not None}
        question_tp += len(wanted & predicted)
        question_pred += len(predicted)
        question_expected += len(wanted)
        details.append({'id': row['id'], 'mode': row['mode'], 'fields': scores,
                        'strict_valid': output.get('strict_valid', False), 'error': output.get('error'),
                        'question_expected': row['questions'], 'question_predicted_normalized': sorted(predicted)})
    correct = known['correct'] + uncertain['correct']
    total = known['total'] + uncertain['total']
    result = {'model': size, 'reference_type': 'agent-reviewed provisional, not independent human gold',
              'primary': {'correct': correct, 'total': total, 'percent': percent(correct,total)},
              'known': dict(known, percent=percent(known['correct'],known['total'])),
              'uncertain': dict(uncertain, percent=percent(uncertain['correct'],uncertain['total'])),
              'by_mode': {k:dict(v,percent=percent(v['correct'],v['total'])) for k,v in by_mode.items()},
              'by_field': {k:dict(v,percent=percent(v['correct'],v['total']),known_percent=percent(v['known_correct'],v['known_total'])) for k,v in by_field.items()},
              'strict_valid': sum(r.get('strict_valid',False) for r in outputs),
              'json_parseable': sum(isinstance(r.get('parsed'),dict) for r in outputs),
              'truncated': sum(r.get('finish_reason') == 'length' for r in outputs),
              'output_count':len(outputs), 'expected_output_count':len(reference['records']),
              'all_scored_fields_correct_documents':sum(all(f['correct'] is not False for f in d['fields'].values()) for d in details),
              'core_correct_and_strict_valid_documents':sum(d['strict_valid'] and all(f['correct'] is not False for f in d['fields'].values()) for d in details),
              'visible_posting_questions': {'matched':question_tp, 'expected':question_expected, 'predicted':question_pred,
                                            'recall_percent':percent(question_tp,question_expected),
                                            'precision_percent':percent(question_tp,question_pred)},
              'latency':latency(outputs),
              'latency_by_mode':{m:latency([r for r in outputs if r['mode']==m]) for m in ('text','image')},
              'details':details}
    (root/size/'score-automatic.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    return {k:v for k,v in result.items() if k != 'details'}


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    args=parser.parse_args()
    for size in ('8b','32b'):
        print(json.dumps(score(args.root,size),ensure_ascii=False))
