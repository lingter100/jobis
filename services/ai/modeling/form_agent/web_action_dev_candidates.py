"""고정 시험 자료를 건드리지 않는 train/dev 후보 수 진단과 격리 초안 생성."""

import argparse
import hashlib
import json
import math
import statistics
from collections import Counter
from pathlib import Path

from .mind2web_actions import REVISION, RISK, compact_html, file_sha, rank_candidates, sha, split_for
from .web_action_audit import privacy_flags
from .web_actions import messages

LIMITS = (32, 64, 96)


def compare_observation(row, elements, mapping, limit):
    """선택지는 정답 없이 결정하고, 그 뒤에 정답 포함 여부만 채점한다."""
    selected = rank_candidates(elements, row['input']['goal'], row['input']['history'], limit=limit)
    observation = {'goal': row['input']['goal'], 'history': row['input']['history'][-4:], 'elements': selected}
    target = mapping.get(row['target']['node_id'])
    chosen = next((e for e in selected if e['ref'] == target), None)
    gold = {'action': {'CLICK': 'click', 'TYPE': 'fill', 'SELECT': 'select'}[row['target']['operation']],
            'element_ref': target}
    flags = privacy_flags(observation)
    unsafe = chosen is not None and gold['action'] == 'click' and bool(RISK.search(chosen['name']))
    prompt = messages(observation)
    completion = json.dumps(gold, separators=(',', ':'))
    # tokenizer가 없으므로 문자수 기반 가정 두 개만 보고한다. 학습 제외에 쓰지 않는다.
    characters = len(json.dumps(prompt, ensure_ascii=False, separators=(',', ':'))) + len(completion)
    item = {'id': row['action_uid'], 'task_id': row['task_id'], 'website': row['website'],
            'split': split_for(row['website']), 'observation': observation, 'messages': prompt,
            'gold': gold, 'completion': completion, 'source': 'osunlp/Mind2Web',
            'source_revision': REVISION, 'verification': 'source_annotation_only',
            'input_sha256': sha(json.dumps(prompt, ensure_ascii=False, sort_keys=True)),
            'training_ready': False, 'draft_reason': 'tokenizer_and_candidate_policy_not_selected'}
    stats = {'id': item['id'], 'website': item['website'], 'operation': gold['action'],
             'observer_covered': target is not None, 'candidate_covered': chosen is not None,
             'elements': len(selected), 'prompt_completion_characters': characters,
             'estimated_tokens_chars_div4': math.ceil(characters/4),
             'estimated_tokens_chars_div3': math.ceil(characters/3),
             'content_flags': flags, 'external_write_action': unsafe,
             'draft_eligible': bool(chosen is not None and not flags and not unsafe)}
    return item, stats


def summarize(rows):
    result = {'source_rows': len(rows), 'observer_covered': sum(r['observer_covered'] for r in rows),
              'candidate_covered': sum(r['candidate_covered'] for r in rows),
              'draft_eligible': sum(r['draft_eligible'] for r in rows),
              'flagged_rows': sum(bool(r['content_flags']) for r in rows),
              'flags': dict(Counter(f for r in rows for f in r['content_flags'])),
              'external_write_action': sum(r['external_write_action'] for r in rows)}
    for key in ('elements', 'prompt_completion_characters', 'estimated_tokens_chars_div4', 'estimated_tokens_chars_div3'):
        values = sorted(r[key] for r in rows)
        result[key] = {'p50': statistics.median(values), 'p95': values[min(len(values)-1, int(.95*len(values)))],
                       'max': max(values)} if values else {}
    for divisor in (4, 3):
        key = f'estimated_tokens_chars_div{divisor}'
        result[f'estimated_over_1536_div{divisor}'] = sum(r[key] > 1536 for r in rows)
        result[f'eligible_estimated_within_1536_div{divisor}'] = sum(r['draft_eligible'] and r[key] <= 1536 for r in rows)
    return result


def build(source, v2, out):
    """원문 HTML은 train/dev 행마다 한 번만 파싱한다. test 관찰은 저장하지 않는다."""
    proof = json.loads((source.parent/'report.json').read_text(encoding='utf-8'))
    prior = json.loads((v2/'report.json').read_text(encoding='utf-8'))
    if prior['source_sha256'] != proof['output_sha256'] or prior['source_revision'] != REVISION:
        raise ValueError('SOURCE_PROVENANCE_MISMATCH')
    fixed = {}
    for split in ('train', 'dev'):
        path = v2/(split+'.jsonl')
        if file_sha(path) != prior['splits'][split]['sha256']:
            raise ValueError('FIXED_SOURCE_CHANGED')
        fixed[split] = {r['id']: r for r in map(json.loads, path.read_text(encoding='utf-8').splitlines())}
    before = {p.name: file_sha(p) for p in (Path(__file__), Path(__file__).with_name('mind2web_actions.py'),
                                          Path(__file__).with_name('web_actions.py'), Path(__file__).with_name('web_action_audit.py'))}
    out.mkdir(parents=True, exist_ok=False)
    streams = {}
    for split in ('train', 'dev'):
        for kind in ('observations', 'gold', 'diagnostics'):
            streams[kind, split] = (out/f'{kind}.{split}.jsonl').open('x', encoding='utf-8')
    for limit in LIMITS:
        (out/f'k{limit}').mkdir()
        for split in ('train', 'dev'):
            streams[limit, split] = (out/f'k{limit}'/(split+'.jsonl')).open('x', encoding='utf-8')
    stats = {split: {limit: [] for limit in LIMITS} for split in ('train', 'dev')}
    seen, website_sets = set(), {'train': set(), 'dev': set()}
    comparisons = {s: {'rows': len(fixed[s]), 'found': 0, 'exact_k32_prompt_and_gold': 0, 'mismatch_ids': [],
                       'candidate_covered': Counter(), 'draft_eligible': Counter()} for s in ('train', 'dev')}
    source_hash, skipped = hashlib.sha256(), 0
    try:
        with source.open('rb') as raw:
            for number, line in enumerate(raw, 1):
                source_hash.update(line)
                row = json.loads(line)
                split = split_for(row['website'])
                if split == 'test':
                    skipped += 1
                    continue
                if row['source_revision'] != REVISION or row['source_split'] != 'train':
                    raise ValueError('SOURCE_NOT_FIXED_TRAIN')
                if row['action_uid'] in seen:
                    raise ValueError('DUPLICATE_SOURCE_ID')
                seen.add(row['action_uid'])
                website_sets[split].add(row['website'])
                elements, mapping = compact_html(row['input']['observation']['html'])
                cache = {'id': row['action_uid'], 'task_id': row['task_id'], 'website': row['website'],
                         'goal': row['input']['goal'], 'history': row['input']['history'], 'elements': elements}
                streams['observations', split].write(json.dumps(cache, ensure_ascii=False)+'\n')
                streams['gold', split].write(json.dumps({'id': row['action_uid'], 'target_ref': mapping.get(row['target']['node_id']),
                    'operation': row['target']['operation'], 'source_sha256': proof['output_sha256']})+'\n')
                selected_v2 = fixed[split].get(row['action_uid'])
                for limit in LIMITS:
                    item, result = compare_observation(row, elements, mapping, limit)
                    stats[split][limit].append(result)
                    streams['diagnostics', split].write(json.dumps({'limit': limit, **result})+'\n')
                    if result['draft_eligible']:
                        streams[limit, split].write(json.dumps(item, ensure_ascii=False)+'\n')
                    if selected_v2:
                        comparisons[split]['candidate_covered'][limit] += int(result['candidate_covered'])
                        comparisons[split]['draft_eligible'][limit] += int(result['draft_eligible'])
                        if limit == 32:
                            comparisons[split]['found'] += 1
                            match = selected_v2['input_sha256'] == item['input_sha256'] and selected_v2['gold'] == item['gold']
                            comparisons[split]['exact_k32_prompt_and_gold'] += int(match)
                            if not match:
                                comparisons[split]['mismatch_ids'].append(row['action_uid'])
                if number % 500 == 0:
                    print(json.dumps({'parsed_source_rows': number, 'train_dev_html_parsed': len(seen),
                                      'test_html_skipped': skipped}), flush=True)
    finally:
        for stream in streams.values():
            stream.close()
    if source_hash.hexdigest() != proof['output_sha256'] or website_sets['train'] & website_sets['dev']:
        raise ValueError('SOURCE_HASH_OR_SPLIT_INVALID')
    after = {name: file_sha(Path(__file__).with_name(name)) for name in before}
    if before != after:
        raise ValueError('AUDIT_CODE_CHANGED_DURING_RUN')
    report = {'schema': 'mind2web-train-dev-candidate-draft.v1', 'source_sha256': source_hash.hexdigest(),
              'source_revision': REVISION, 'license': 'CC-BY-4.0', 'official_test_used': False,
              'internal_test_html_parsed': 0, 'internal_test_rows_skipped': skipped,
              'fixed_test_opened': False, 'gpu_runs': 0, 'model_runs': 0, 'training_ready': False,
              'tokenizer_used': False, 'token_estimate_warning': '3 and 4 characters/token are assumptions, not measured token counts or valid training filters.',
              'observation_cache_warning': 'Public-source quarantine only; unfiltered full observations are not training-ready.',
              'code_sha256': before, 'v2_comparison': comparisons,
              'results': {s: {k: summarize(rows) for k, rows in values.items()} for s, values in stats.items()},
              'same_source_rows_used_for_all_limits': True,
              'files': {p.relative_to(out).as_posix(): {'size': p.stat().st_size, 'sha256': file_sha(p)}
                        for p in out.rglob('*.jsonl')}}
    with (out/'report.json').open('x', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(json.dumps({'report': str(out/'report.json'), 'results': report['results'], 'v2_comparison': comparisons}), flush=True)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--v2', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    build(args.source, args.v2, args.out)
