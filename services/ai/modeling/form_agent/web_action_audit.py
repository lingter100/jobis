"""공개 행동 변환의 출처·분할·후보 포함률을 GPU 없이 감사한다.

원문을 출력하지 않는다. 후보 안 정답률의 분모와 전체 원본 분모를 별도로 남긴다.
"""

import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from itertools import pairwise
from pathlib import Path

from . import mind2web_actions as conversion
from .web_actions import messages, validate_action

PHONE = re.compile(r'(?<![\w\d])(?:\+\d{1,3}[ .-]?)?(?:\(\d{3}\)[ .-]?|\d{3}[.-])\d{3}[ .-]\d{4}(?!\d)')
CARD = re.compile(r'(?<!\d)(?:\d{4}[ -]){3}\d{4}(?!\d)')
EXTRA_SENSITIVE = re.compile(r'\b(?:passport|driver.?s licen[cs]e|date of birth|routing number|security code|cvv|cvc)\b', re.IGNORECASE)
EXTRA_WRITE = re.compile(r'\b(?:i agree|agree and|accept cookies|accept all cookies|allow all|log ?in|sign ?in|place order|complete purchase|confirm reservation|complete booking)\b', re.IGNORECASE)


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024*1024), b''):
            h.update(chunk)
    return h.hexdigest()


def privacy_flags(observation):
    raw = json.dumps(observation, ensure_ascii=False)
    result = [name for name, pattern in [('phone_pattern', PHONE),
              ('sensitive_context', EXTRA_SENSITIVE), ('email_or_password_context', conversion.SENSITIVE)] if pattern.search(raw)]
    # 스포츠·교통 검색의 연도 목록은 카드 번호로 오인하지 않는다.
    for match in CARD.finditer(raw):
        groups = [int(v) for v in re.findall(r'\d{4}', match.group())]
        years = all(1900 <= v <= 2100 for v in groups) and all(abs(a-b) == 1 for a, b in pairwise(groups))
        if not years:
            result.append('card_pattern')
            break
    return result


def validate_selected(root):
    report = json.loads((root/'report.json').read_text(encoding='utf-8'))
    rows, problems, counts, flags = {}, [], {}, []
    for split in ('train', 'dev', 'test'):
        path = root/(split+'.jsonl')
        if digest(path) != report['splits'][split]['sha256']:
            problems.append({'split': split, 'reason': 'SPLIT_HASH_CHANGED'})
        values = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]
        counts[split] = len(values)
        if len(values) != report['splits'][split]['selected']:
            problems.append({'split': split, 'reason': 'SPLIT_ROW_COUNT_CHANGED'})
        seen = set()
        for row in values:
            key = row['id']
            if key in rows:
                problems.append({'id': key, 'reason': 'DUPLICATE_ID'})
            rows[key] = row
            if (row.get('source') != 'osunlp/Mind2Web' or row.get('source_revision') != conversion.REVISION
                    or row.get('verification') != 'source_annotation_only'):
                problems.append({'id': key, 'reason': 'ROW_PROVENANCE_CHANGED'})
            if row['split'] != split or conversion.split_for(row['website']) != split:
                problems.append({'id': key, 'reason': 'SPLIT_ASSIGNMENT_CHANGED'})
            expected = hashlib.sha256(json.dumps(row['messages'], ensure_ascii=False, sort_keys=True).encode()).hexdigest()
            if expected != row['input_sha256'] or row['messages'] != messages(row['observation']):
                problems.append({'id': key, 'reason': 'INPUT_MESSAGES_CHANGED'})
            if expected in seen:
                problems.append({'id': key, 'reason': 'DUPLICATE_INPUT'})
            seen.add(expected)
            try:
                if validate_action(json.loads(row['completion']), row['observation']) != row['gold']:
                    problems.append({'id': key, 'reason': 'TARGET_CONTRACT_MISMATCH'})
            except ValueError:
                problems.append({'id': key, 'reason': 'TARGET_CONTRACT_INVALID'})
            for flag in privacy_flags(row['observation']):
                flags.append({'id': key, 'split': split, 'reason': flag})
            target = next((e for e in row['observation']['elements'] if e['ref'] == row['gold']['element_ref']), {})
            if row['gold']['action'] in {'click', 'check'} and EXTRA_WRITE.search(target.get('name', '')):
                flags.append({'id': key, 'split': split, 'reason': 'authentication_or_consent_action'})
    overlaps = []
    for key in ('id', 'task_id', 'website', 'input_sha256'):
        for left, right in [('train', 'dev'), ('train', 'test'), ('dev', 'test')]:
            overlap = {r[key] for r in rows.values() if r['split'] == left} & {r[key] for r in rows.values() if r['split'] == right}
            if overlap:
                overlaps.append({'field': key, 'left': left, 'right': right, 'count': len(overlap)})
    return rows, {'counts': counts, 'problems': problems, 'overlaps': overlaps, 'content_flags': flags}


def coverage_summary(results, audit_report):
    """모델 정답만으로 후보 검색 실패를 숨기지 않게 별도 분모를 함께 반환한다."""
    total = audit_report['by_split']['test']
    if len(results) != total['selected'] or len({r['id'] for r in results}) != len(results):
        raise ValueError('EVALUATED_ROW_COUNT_MISMATCH')
    correct = sum(r.get('exact') is True for r in results)
    sites = {}
    for website in sorted({r['website'] for r in results}):
        subset = [r for r in results if r['website'] == website]
        sites[website] = {'evaluated': len(subset), 'correct': sum(r.get('exact') is True for r in subset),
                          'source_rows': audit_report['by_website'][website]['source_rows']}
    return {'evaluated_rows': len(results), 'correct': correct,
            'conditional_action_accuracy': correct/len(results) if results else None,
            'website_macro_conditional_accuracy': sum(v['correct']/v['evaluated'] for v in sites.values())/len(sites) if sites else None,
            'source_rows': total['source_rows'], 'observer_covered': total['observer_covered'],
            'ranker_covered': total['ranker_covered'], 'eligible': total['eligible'],
            'unmeasured_source_rows': total['source_rows']-len(results),
            'confirmed_correct_per_source_row': correct/total['source_rows'] if total['source_rows'] else None,
            'by_website': sites,
            'limit': 'Conditional accuracy applies only to measured candidates. Confirmed-correct/source is coverage evidence, not official benchmark or live task success.'}


def audit(source, selected, out):
    out.mkdir(parents=True, exist_ok=False)
    source_report = json.loads((source/'report.json').read_text(encoding='utf-8'))
    selected_report = json.loads((selected/'report.json').read_text(encoding='utf-8'))
    raw_path = source/'quarantine.jsonl'
    source_hash = digest(raw_path)
    if source_hash != source_report['output_sha256'] or source_hash != selected_report['source_sha256']:
        raise ValueError('SOURCE_HASH_MISMATCH')
    conversion_path = Path(conversion.__file__)
    start_hash = digest(conversion_path)
    rows, report = validate_selected(selected)
    by_split, by_website, by_operation = defaultdict(Counter), defaultdict(Counter), defaultdict(Counter)
    source_ids, bad_history, input_changes, source_missing, excluded = set(), [], [], [], []
    for line in raw_path.open(encoding='utf-8'):
        row = json.loads(line)
        key = row['action_uid']
        source_ids.add(key)
        split = conversion.split_for(row['website'])
        counters = [by_split[split], by_website[row['website']], by_operation[split+':'+row['target']['operation']]]
        for counter in counters:
            counter['source_rows'] += 1
        if len(row['input']['history']) != row['step_index']:
            bad_history.append(key)
        elements, mapping = conversion.compact_html(row['input']['observation']['html'])
        ref = mapping.get(row['target']['node_id'])
        observed = ref is not None
        ranked = conversion.rank_candidates(elements, row['input']['goal'], row['input']['history'])
        covered = observed and ref in {e['ref'] for e in ranked}
        converted, reason = conversion.convert(row)
        for counter in counters:
            counter['observer_covered'] += int(observed)
            counter['ranker_covered'] += int(covered)
            counter['eligible'] += int(converted is not None)
            counter['selected'] += int(key in rows)
            if reason:
                counter['excluded:'+reason] += 1
        if key in rows:
            if converted is None or converted['messages'] != rows[key]['messages'] or converted['gold'] != rows[key]['gold']:
                input_changes.append(key)
        elif split == 'test':
            excluded.append({'id': key, 'website': row['website'], 'operation': row['target']['operation'],
                             'reason': reason or 'sampling_cap', 'observer_covered': observed, 'ranker_covered': covered})
    source_missing = sorted(set(rows)-source_ids)
    end_hash = digest(conversion_path)
    report.update(schema='mind2web-action-audit.v1', source_sha256=source_hash,
                  source_revision=selected_report['source_revision'], official_test_used=False,
                  conversion_code_sha256=start_hash, conversion_code_changed_during_audit=start_hash != end_hash,
                  history_length_mismatches=bad_history, selected_source_mismatches=input_changes,
                  selected_source_missing=source_missing,
                  by_split={k: dict(v) for k, v in by_split.items()},
                  by_website={k: dict(v) for k, v in by_website.items()},
                  by_operation={k: dict(v) for k, v in by_operation.items()},
                  interpretation='Selected accuracy is conditional on observer/ranker coverage. Uncovered test rows are not successful actions.',
                  privacy_limit='Automated lexical flags, not a guarantee that every personal datum was removed.')
    report['structural_pass'] = not any([report['problems'], report['overlaps'], bad_history, input_changes, source_missing, start_hash != end_hash])
    report['training_review_pass'] = report['structural_pass'] and not report['content_flags']
    (out/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    (out/'heldout-excluded.jsonl').write_text(''.join(json.dumps(r)+'\n' for r in excluded), encoding='utf-8')
    print(json.dumps({'structural_pass': report['structural_pass'], 'training_review_pass': report['training_review_pass'],
                      'counts': report['counts'], 'content_flag_counts': dict(Counter(r['reason'] for r in report['content_flags'])),
                      'by_split': report['by_split']}))
    return report


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source', type=Path, required=True)
    p.add_argument('--selected', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    a = p.parse_args()
    audit(a.source, a.selected, a.out)
