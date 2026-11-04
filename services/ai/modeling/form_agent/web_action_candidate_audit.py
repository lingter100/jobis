"""정답 강제 포함 없이 후보 수만 바꿔 검색 손실과 관찰 길이를 측정한다."""
import argparse
import json
import statistics
from pathlib import Path

from .mind2web_actions import compact_html, file_sha, rank_candidates, split_for


def sweep(source, out, cached=False):
    out.mkdir(parents=True, exist_ok=False)
    summary = {'input_sha256': file_sha(source), 'cached_observations': cached, 'split': 'test', 'model_runs': 0,
               'scope': 'candidate recall before policy exclusions; not model or browser success', 'raw_rows': 0,
               'observer_covered': 0, 'limits': {}, 'by_operation': {}}
    rows = []
    for line in source.open(encoding='utf-8'):
        row = json.loads(line)
        if split_for(row['website']) != 'test':
            continue
        if cached:
            elements, target, operation = row['elements'], row['gold_ref_for_audit_only'], row['gold_operation_for_audit_only']
            goal, history, row_id = row['goal'], row['history'], row['id']
        else:
            elements, mapping = compact_html(row['input']['observation']['html'])
            target, operation = mapping.get(row['target']['node_id']), row['target']['operation']
            goal, history, row_id = row['input']['goal'], row['input']['history'], row['action_uid']
        result = {'id': row_id, 'website': row['website'], 'operation': operation,
                  'observer_covered': target is not None, 'available_elements': len(elements), 'limits': {}}
        for limit in (32, 64, 96, 128, 256):
            selected = rank_candidates(elements, goal, history, limit=limit)
            result['limits'][str(limit)] = {'covered': target is not None and target in {e['ref'] for e in selected},
                                           'characters': len(json.dumps(selected, ensure_ascii=False, separators=(',', ':')))}
        rows.append(result)
    summary['raw_rows'] = len(rows)
    summary['observer_covered'] = sum(r['observer_covered'] for r in rows)
    for limit in ('32', '64', '96', '128', '256'):
        lengths = sorted(r['limits'][limit]['characters'] for r in rows)
        summary['limits'][limit] = {'covered': sum(r['limits'][limit]['covered'] for r in rows),
                                   'element_json_characters_p50': statistics.median(lengths),
                                   'element_json_characters_p95': lengths[int(.95*len(lengths))]}
    for operation in sorted({r['operation'] for r in rows}):
        subset = [r for r in rows if r['operation'] == operation]
        summary['by_operation'][operation] = {'rows': len(subset), 'observer_covered': sum(r['observer_covered'] for r in subset),
            'recall_counts': {limit: sum(r['limits'][limit]['covered'] for r in subset) for limit in ('32', '64', '96', '128', '256')}}
    (out/'report.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
    (out/'rows.jsonl').write_text(''.join(json.dumps(r)+'\n' for r in rows), encoding='utf-8')
    print(json.dumps(summary))
    return summary


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--cached', action='store_true')
    a = p.parse_args()
    sweep(a.source, a.out, a.cached)
