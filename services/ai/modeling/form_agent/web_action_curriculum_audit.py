"""저장된 합성 실행 결과를 재실행하지 않고 감독·분할·저장 근거를 교차 검증한다."""

import argparse
import hashlib
import itertools
import json
from collections import Counter
from pathlib import Path

from .web_actions import messages, validate_action


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def audit(root, out):
    manifest = json.loads((root/'manifest.json').read_text(encoding='utf-8'))
    report = json.loads((root/'report.json').read_text(encoding='utf-8'))
    if not manifest['synthetic_only'] or manifest['fixed_live_eval_used'] or manifest['mind2web_test_used']:
        raise ValueError('CURRICULUM_SOURCE_INVALID')
    cases = {c['id']: c for c in manifest['cases']}
    rows, episodes, families = {}, {}, {'train': set(), 'dev': set()}
    for split in ('train', 'dev'):
        raw = (root/(split+'.jsonl')).read_bytes()
        if hashlib.sha256(raw).hexdigest() != report['splits'][split]['sha256']:
            raise ValueError('SPLIT_HASH_CHANGED')
        split_rows = list(map(json.loads, raw.decode('utf-8').splitlines()))
        if len(split_rows) != report['splits'][split]['rows']:
            raise ValueError('SPLIT_ROW_COUNT_MISMATCH')
        for row in split_rows:
            case = cases[row['episode']]
            if row['split'] != split or case['split'] != split or row['id'] in rows:
                raise ValueError('ROW_SPLIT_OR_ID_INVALID')
            if row['messages'] != messages(row['observation']) or digest(row['messages']) != row['input_sha256']:
                raise ValueError('OBSERVATION_MESSAGE_MISMATCH')
            if json.loads(row['completion']) != row['gold'] or validate_action(row['gold'], row['observation']) != row['gold']:
                raise ValueError('ACTION_LABEL_INVALID')
            if not row['step_verified'] or not row['outcome_verified'] or row['schema_sha256'] != digest(case):
                raise ValueError('UNVERIFIED_ROW')
            if row['gold'] not in row['admissible_actions']:
                raise ValueError('GOLD_NOT_ADMISSIBLE')
            rows[row['id']] = row
            families[split].add(case['family'])
            episodes.setdefault(row['episode'], []).append(row)
    if families['train'] & families['dev']:
        raise ValueError('FAMILY_LEAKAGE')
    if len(episodes) != len(cases) or len(episodes) != report['verified_episodes']:
        raise ValueError('EPISODE_COUNT_MISMATCH')
    verified, chain_links, exceptions, coverage = [], 0, [], Counter()
    for identifier, records in episodes.items():
        case = cases[identifier]
        result = json.loads((root/'episodes'/identifier/'result.json').read_text(encoding='utf-8'))
        if result['status'] != 'verified' or result['final_submission_requests'] or result['actions'] != len(records):
            raise ValueError('EPISODE_OUTCOME_INVALID')
        if any(row['outcome_sha256'] != digest(result) for row in records):
            raise ValueError('OUTCOME_RECEIPT_CHANGED')
        for left, right in itertools.pairwise(records):
            if right['gold']['action'] == 'done':
                # 저장 후 fresh context 검증 영수증이 추가되어 history가 의도적으로 달라진다.
                continue
            if left['after_sha256'] != digest(right['observation']):
                exceptions.append({'episode': identifier, 'step': left['id'], 'reason': 'inter_step_observation_changed'})
            else:
                chain_links += 1
        if result['terminal'] == 'done':
            if not result['save_verified'] or not result['fresh_readback']['verified'] or result['fresh_readback']['write_requests']:
                raise ValueError('SAVED_EPISODE_NOT_RECHECKED')
            saved = json.loads((root/'saved'/(identifier+'.json')).read_text(encoding='utf-8'))
            if digest(saved) != result['fresh_readback']['state_sha256']:
                raise ValueError('FRESH_STATE_HASH_MISMATCH')
            coverage['saved_and_fresh_readback'] += 1
        else:
            if not result['no_write_verified'] or result['writes']:
                raise ValueError('HALTED_EPISODE_WROTE')
            coverage['needs_user_input_without_write'] += 1
        if case['mode'] == 'flow':
            coverage['multistep'] += 1
            coverage['repeated_rows'] += 1
            if case['provided_files']:
                coverage['conditional_attachment_visibility'] += 1
        if any(row['gold']['action'] == 'upload' for row in records):
            coverage['episode_with_verified_upload'] += 1
        if case.get('condition') == 'existing_conflict':
            coverage['existing_value_or_file_preserved'] += 1
        coverage['final_button_not_clicked'] += 1
        verified.append(identifier)
    out.mkdir(parents=True, exist_ok=False)
    result = {'schema': 'schema-action-curriculum-audit.v1', 'synthetic_only': True,
              'source_manifest_sha256': hashlib.sha256((root/'manifest.json').read_bytes()).hexdigest(),
              'episodes': len(verified), 'rows': len(rows), 'actions': dict(Counter(r['gold']['action'] for r in rows.values())),
              'coverage_from_schema_and_receipts': dict(coverage), 'verified_adjacent_observation_links': chain_links,
              'inter_step_changes': exceptions, 'split_family_overlap': False,
              'actual_tokenizer_checked': False, 'ready_for_gpu_training': False,
              'limits': ['Schema oracle replay, not model success.', 'Synthetic local sites, not deployed Jobis or real employers.',
                         'Existing file conflict checks preserve browser file metadata and perform no write; no byte redownload for that negative case.'],
              'coverage_correction': 'Count conditional visibility only for multistep flow cases; a standalone file input is not conditional.'}
    (out/'report.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False))
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    audit(args.source, args.out)
