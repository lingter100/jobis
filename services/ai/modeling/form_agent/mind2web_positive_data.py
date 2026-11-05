"""공식 대체 정답을 보존한 별도 train 보충 자료와 dev 보완 자료를 만든다.

기존 원본·고정 평가·기존 학습 파일은 수정하지 않는다. 출력 gold 하나는 고정된
대표 정답이며 허용 집합도 함께 보존한다. 복수 정답 표시는 모델 입력에 넣지 않는다.
"""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

from app.ai import web_action_observation as protocol

from . import web_action_observation_v4 as v4
from .mind2web_actions import REVISION, RISK, Tree, compact_html, file_sha, rank_candidates, sha, split_for
from .mind2web_positive_audit import array_items, labels
from .web_action_audit import privacy_flags
from .web_action_mixed_train import digest, read_source
from .web_action_reserialize import public_history
from .web_action_v4_data import check_action, check_splits, write
from .web_actions import validate_action

TEXT_INPUTS = {'', 'text', 'search', 'email', 'tel', 'url', 'number', 'date', 'time', 'datetime-local', 'month'}


def compatible(operation, tag, attrs):
    """공식 정답이어도 현재 실행기의 명령으로 조작할 수 없는 요소는 사용하지 않는다."""
    if ('disabled' in attrs or 'hidden' in attrs or attrs.get('aria_disabled') == 'true'
            or attrs.get('aria-disabled') == 'true'):
        return False
    if operation == 'CLICK':
        return True  # 호출자는 정답과 무관하게 이미 수집한 interactive 후보만 전달한다.
    if operation == 'TYPE':
        if 'readonly' in attrs or attrs.get('aria-readonly', attrs.get('aria_readonly')) == 'true':
            return False
        return (tag == 'textarea' or (tag == 'input' and attrs.get('type', '').lower() in TEXT_INPUTS)
                or attrs.get('contenteditable', '').lower() in {'', 'true', 'plaintext-only'} and 'contenteditable' in attrs)
    # 공개 SELECT의 옵션 선택 감독은 실제 native select에만 적용한다.
    # ARIA combobox는 연결 옵션과 표시값 증거가 추가로 필요한 별도 실행 계약이다.
    return operation == 'SELECT' and tag == 'select'


def build_row(task, index):
    action = task['actions'][index]
    category, positive_ids = labels(action)
    if not positive_ids:
        return None, 'no_official_positive'
    elements, mapping = compact_html(action['cleaned_html'])
    selected = rank_candidates(elements, task['confirmed_task'], task['action_reprs'][:index], limit=32)
    original = {'goal': task['confirmed_task'], 'history': task['action_reprs'][:index][-4:], 'elements': selected}
    if privacy_flags(original):
        return None, 'privacy_flags'
    tree = Tree()
    tree.feed(action['cleaned_html'])
    attributes = {str(node['attrs']['backend_node_id']): node for node in tree.nodes if node['attrs'].get('backend_node_id')}
    selected_refs = {element['ref'] for element in selected}
    selected_by_ref = {element['ref']: element for element in selected}
    operation = action['operation']['op']
    allowed_ids = [node for node in mapping if node in positive_ids and mapping[node] in selected_refs
                   and compatible(operation, attributes[node]['tag'], attributes[node]['attrs'])
                   and not (operation == 'CLICK' and RISK.search(selected_by_ref[mapping[node]]['name']))]
    if not allowed_ids:
        return None, 'no_command_compatible_positive'
    positives = {str(item['backend_node_id']): item for item in action['pos_candidates']}
    originals = [node for node in allowed_ids if positives[node].get('is_original_target')]
    tops = [node for node in allowed_ids if positives[node].get('is_top_level_target')]
    chosen = (originals if len(originals) == 1 else tops if len(tops) == 1 else allowed_ids)[0]
    action_name = {'CLICK': 'click', 'TYPE': 'fill', 'SELECT': 'select'}[operation]
    admissible = [{'action': action_name, 'element_ref': mapping[node]} for node in allowed_ids]
    gold = {'action': action_name, 'element_ref': mapping[chosen]}
    normalized = protocol.normalize({**original, 'schema_version': protocol.SCHEMA,
        'history': [public_history(line) for line in original['history']], 'target': None, 'materials': None,
        'execution_state': dict(protocol.UNKNOWN_STATE)})
    for value in admissible:
        validate_action(value, normalized)
    messages = v4.messages(normalized)
    row = {'id': action['action_uid'], 'task_id': task['annotation_id'], 'website': task['website'],
        'split': split_for(task['website']), 'source': 'osunlp/Mind2Web', 'source_revision': REVISION,
        'source_kind': 'mind2web', 'observation': v4.pack(normalized), 'messages': messages,
        'gold': gold, 'completion': json.dumps(gold, separators=(',', ':')), 'input_sha256': digest(messages),
        'serialization_schema': v4.SCHEMA, 'verification': 'official_equivalent_element_annotation_only',
        'admissible_actions': admissible, 'official_positive_targets': [
            {'node_id': node, 'original': bool(item.get('is_original_target')),
             'top_level': bool(item.get('is_top_level_target'))} for node, item in positives.items()],
        'gold_selection': 'unique admissible original, otherwise unique admissible top-level, otherwise DOM order',
        'source_action_sha256': digest(action), 'source_category': category['category'],
        'training_ready': False, 'runtime_replayed': False}
    if v4.unpack(row['observation']) != normalized:
        raise ValueError('POSITIVE_OBSERVATION_ROUNDTRIP_FAILED')
    check_action(row, compact=True)
    return row, None


def action_set(row):
    values = row.get('admissible_actions', [row['gold']])
    if not values or row['gold'] not in values:
        raise ValueError('POSITIVE_GOLD_NOT_IN_ALLOWED_SET')
    observation = v4.unpack(row['observation'])
    for action in values:
        if action['action'] != row['gold']['action']:
            raise ValueError('POSITIVE_OPERATION_CHANGED')
        validate_action(action, observation)
    return {digest(action): action for action in values}


def setwise_correct(row, prediction):
    """대표 gold와 다른 공식 허용 요소도 같은 행동이면 정답이다."""
    return digest(prediction) in action_set(row)


def combine(base, additions):
    """동일 입력의 허용 교집합만 사용하며, 충돌할 때 어느 정답도 임의 선택하지 않는다."""
    groups = defaultdict(list)
    for origin, rows in (('existing', base), ('additional', additions)):
        for row in rows:
            groups[row['input_sha256']].append((origin, row))
    result, report = [], []
    for input_hash, records in groups.items():
        allowed = [action_set(row) for _, row in records]
        common = set(allowed[0]).intersection(*(set(values) for values in allowed[1:]))
        if not common:
            report.append({'input_sha256': input_hash, 'reason': 'disjoint_official_or_recorded_targets',
                           'excluded_ids': [row['id'] for _, row in records]})
            continue
        owner, representative = records[0]
        original_choice = digest(representative['gold'])
        selected = original_choice if original_choice in common else min(common)
        merged = dict(representative)
        merged['gold'] = allowed[0][selected]
        merged['completion'] = json.dumps(merged['gold'], separators=(',', ':'))
        merged['admissible_actions'] = [allowed[0][key] for key in sorted(common)]
        if len(records) > 1:
            merged['merged_official_source_ids'] = [row['id'] for _, row in records]
            report.append({'input_sha256': input_hash, 'reason': 'shared_acceptable_targets',
                           'kept_id': merged['id'], 'excluded_ids': [row['id'] for _, row in records[1:]],
                           'common_target_count': len(common), 'existing_retained': owner == 'existing'})
        result.append(merged)
    return result, report


def build(source, audit_root, base, out):
    if out.exists():
        raise ValueError('OUTPUT_EXISTS_PRESERVE_PREVIOUS')
    proof = json.loads((audit_root/'report.json').read_text(encoding='utf-8'))
    manifest = json.loads((source/'manifest.json').read_text(encoding='utf-8'))
    if (file_sha(source/'manifest.json') != proof['source_manifest_sha256']
            or file_sha(audit_root/'rows.jsonl') != proof['rows_sha256'] or manifest['revision'] != REVISION):
        raise ValueError('POSITIVE_AUDIT_SOURCE_CHANGED')
    wanted = {row['action_key_sha256']: row for row in map(json.loads,
        (audit_root/'rows.jsonl').read_text(encoding='utf-8').splitlines()) if row.get('policy_eligible_any_positive')}
    existing = {split: read_source(base, split)[0] for split in ('train', 'dev')}
    original_hashes = {split: file_sha(base/(split+'.jsonl')) for split in existing}
    rows, exclusions, matched = {'train': [], 'dev': []}, [], set()
    for entry in manifest['files']:
        path = source/Path(entry['path']).name
        if path.stat().st_size != entry['size'] or file_sha(path) != entry['sha256']:
            raise ValueError('OFFICIAL_SOURCE_HASH_CHANGED')
        for task in array_items(path):
            split = split_for(task['website'])
            if split == 'test':
                continue
            for index, action in enumerate(task['actions']):
                key = sha(action['action_uid'])
                if key not in wanted:
                    continue
                if key in matched or wanted[key]['split'] != split:
                    raise ValueError('POSITIVE_ID_OR_SPLIT_CHANGED')
                matched.add(key)
                row, reason = build_row(task, index)
                if row is None:
                    exclusions.append({'action_key_sha256': key, 'split': split, 'reason': reason})
                else:
                    rows[split].append(row)
        print(json.dumps({'source_file': path.name, 'matched': len(matched)}), flush=True)
    if matched != set(wanted):
        raise ValueError('AUDITED_CANDIDATE_NOT_FOUND')
    for values in (*rows.values(), *existing.values()):
        for row in values:
            check_action(row, compact=True)
    check_splits({'train': existing['train']+rows['train'], 'dev': existing['dev']+rows['dev']})
    supplement, duplicates = {}, {}
    for split, values in rows.items():
        supplement[split], duplicates[split] = combine([], values)
    union_train, union_conflicts = combine(existing['train'], supplement['train'])
    union = {'train': union_train, 'dev': existing['dev']}
    check_splits(union)
    out.mkdir(parents=True)
    shared = {'schema': 'web-action.v4-reserialization.v1', 'source_kind': 'mind2web',
        'model_observation_schema': v4.SCHEMA, 'roundtrip_all_rows': True,
        'official_positive_audit_sha256': file_sha(audit_root/'report.json'),
        'source_manifest_sha256': proof['source_manifest_sha256'], 'source_revision': REVISION,
        'original_splits_preserved': True, 'cross_split_overlap': 0,
        'label_semantics': 'single executable representative plus pre-existing official acceptable element set',
        'newly_invented_labels': 0, 'fixed_evaluation_changed': False,
        'source_references': proof['official_references'], 'builder_sha256': file_sha(Path(__file__))}
    write(out/'supplement', supplement, {**shared, 'pre_command_filter': dict(Counter(x['split'] for x in wanted.values())),
        'command_exclusions': exclusions, 'duplicate_exclusions': duplicates,
        'dev_usage': 'supplement only; not a replacement for the fixed existing dev100'})
    write(out/'union', union, {**shared, 'base_report_sha256': file_sha(base/'report.json'),
        'source_data_sha256': original_hashes, 'union_exclusions': union_conflicts,
        'source_rows': {split: len(existing[split]) for split in existing},
        'additional_rows': {split: len(supplement[split]) for split in supplement},
        'dev_usage': 'existing dev100 preserved byte-for-byte'})
    # 원래 개발100개의 줄 순서·JSON 공백까지 유지한다.
    (out/'union/dev.jsonl').write_bytes((base/'dev.jsonl').read_bytes())
    union_report_path = out/'union/report.json'
    union_report = json.loads(union_report_path.read_text(encoding='utf-8'))
    union_report['data_sha256']['dev'] = file_sha(out/'union/dev.jsonl')
    union_report_path.write_text(json.dumps(union_report, ensure_ascii=False, indent=2), encoding='utf-8')
    if any(file_sha(base/(split+'.jsonl')) != expected for split, expected in original_hashes.items()):
        raise ValueError('BASE_SOURCE_MUTATED')
    result = {'schema': 'mind2web-official-positive-recovery.v1', 'model_calls': 0, 'test_action_access': False,
        'new_sources': {split: len(supplement[split]) for split in supplement},
        'union_train': len(union_train), 'existing_dev_bytes_unchanged': True,
        'command_exclusions': exclusions, 'union_exclusions': union_conflicts,
        'supplement_report_sha256': file_sha(out/'supplement/report.json'),
        'union_report_sha256': file_sha(union_report_path), 'training_ready': False,
        'remaining_checks': ['actual tokenizer budget', 'same dev matrix and separate supplementary dev scoring',
                             'model-generated closed-loop behavior', 'actual PC runtime verification']}
    (out/'report.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('source', 'audit', 'base', 'out'):
        parser.add_argument('--'+name, type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(build(args.source, args.audit, args.base, args.out), ensure_ascii=False))
