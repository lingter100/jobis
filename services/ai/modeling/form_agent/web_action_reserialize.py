"""고정 train/dev의 관찰만 v3로 다시 직렬화한다. 브라우저·GPU·test 자료는 열지 않는다."""

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

from app.ai import web_action_observation as protocol

from .web_action_constraints import metadata_key
from .web_actions import validate_action


def file_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def public_history(line):
    label, separator, operation = line.rpartition(' -> ')
    action = {'TYPE': 'fill', 'CLICK': 'click', 'SELECT': 'select'}.get(operation.split(':', 1)[0].strip())
    if not separator or action is None:
        return protocol.action_history({'action': 'unknown'})
    return protocol.action_history({'action': action, 'label': label})


def browser_observation(original, history, execution_state, application_ref=None, constraints=None):
    """학습 원본과 live 평가의 동일 Python 관찰에서 모델 메타데이터만 만든다."""
    observation = json.loads(json.dumps(original))
    goal, marker, encoded = original['goal'].partition('\nAvailable approved materials: ')
    if not marker:
        raise ValueError('SOURCE_CATALOG_MISSING')
    catalog, end = json.JSONDecoder().raw_decode(encoded)
    observation.update(schema_version=protocol.SCHEMA, goal=goal+encoded[end:], target=None,
                       materials=[], history=history[-4:], execution_state=execution_state)
    for index, material in enumerate(catalog):
        metadata = {key: material[key] for key in (*protocol.MATERIAL_TEXT, 'characters', 'utf16_units') if key in material}
        metadata['material_ref'] = 'r'+str(index)
        metadata['application_ref'] = 'selected' if material.get('application') == application_ref else None
        observation['materials'].append(metadata)
    for element in observation['elements']:
        if constraints is not None:
            current = constraints.get(element['ref'], constraints.get(metadata_key(element)))
            if element.get('type') == 'file' and current is None:
                raise ValueError('FILE_CONSTRAINT_NOT_RECOVERED')
            if current is not None:
                element.update(current)
        element['valuePresent'] = (element['checked'] if element.get('type') in {'checkbox', 'radio'} and 'checked' in element
                                   else element.get('value') not in (None, '', []))
        element.setdefault('readonly', False)
        element.setdefault('required', False)
    return protocol.normalize(observation)


def convert(source, out, source_kind, constraints_path=None):
    if source_kind not in {'curriculum', 'mind2web'}:
        raise ValueError('SOURCE_KIND_INVALID')
    source_report = json.loads((source/'report.json').read_text(encoding='utf-8'))
    constraints = None if constraints_path is None else json.loads(constraints_path.read_text(encoding='utf-8'))
    if constraints is not None and (source_kind != 'curriculum' or constraints['source_manifest_sha256'] != file_hash(source/'manifest.json')
                                   or constraints['write_requests'] != 0):
        raise ValueError('CONSTRAINT_SOURCE_MISMATCH')
    out.mkdir(parents=True, exist_ok=False)
    report = {'schema': 'web-action.v3-reserialization.v1', 'source_kind': source_kind,
              'model_observation_schema': protocol.SCHEMA, 'rows': {}, 'data_sha256': {},
              'source_data_sha256': {}, 'source_report_sha256': file_hash(source/'report.json'),
              'serializer_sha256': file_hash(Path(protocol.__file__)),
              'transformer_sha256': file_hash(Path(__file__)),
              'constraints_sha256': None if constraints_path is None else file_hash(constraints_path),
              'system_sha256': hashlib.sha256(protocol.SYSTEM_V3.encode()).hexdigest(),
              'browser_runs': 0, 'gpu_runs': 0, 'test_read': False,
              'labels_changed': 0, 'truncated_rows': 0, 'training_ready': False,
              'limitations': ['fixed candidate coverage unchanged', 'actual tokenizer budget still required'],
              'machine_state_rows': {}, 'action_counts': {}}
    seen_splits, grouped_results = {}, {}
    for split in ('train', 'dev'):
        path = source/(split+'.jsonl')
        prior = file_hash(path)
        if source_report['splits'][split]['sha256'] != prior:
            raise ValueError('SOURCE_HASH_CHANGED')
        report['source_data_sha256'][split] = prior
        rows = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]
        result_rows, history, save_seen = [], {}, set()
        for row in rows:
            if row['split'] != split:
                raise ValueError('SOURCE_SPLIT_MISMATCH')
            original = row['observation']
            if digest(row['messages']) != row['input_sha256'] or json.loads(row['messages'][1]['content']) != original:
                raise ValueError('SOURCE_INPUT_CHANGED')
            observation = json.loads(json.dumps(original))
            observation.update(schema_version=protocol.SCHEMA, target=None, materials=None,
                               execution_state=dict(protocol.UNKNOWN_STATE))
            if source_kind == 'curriculum':
                episode = row['episode']
                group = row['family']
                if group in seen_splits and seen_splits[group] != split:
                    raise ValueError('FAMILY_SPLIT_OVERLAP')
                seen_splits[group] = split
                if episode not in grouped_results:
                    grouped_results[episode] = json.loads((source/'episodes'/episode/'result.json').read_text(encoding='utf-8'))
                proof = grouped_results[episode]
                if proof['status'] != 'verified' or row['outcome_sha256'] != digest(proof):
                    raise ValueError('SOURCE_OUTCOME_CHANGED')
                state = {'save_status': 'not_requested', 'readback_status': 'not_checked'}
                if episode in save_seen:
                    if (proof.get('save_verified') is not True or proof.get('fresh_readback', {}).get('verified') is not True
                            or proof['fresh_readback'].get('write_requests') != 0):
                        raise ValueError('FRESH_EVIDENCE_MISSING')
                    state = {'save_status': 'acknowledged', 'readback_status': 'verified'}
                observation = browser_observation(original, history.get(episode, []), state, episode,
                                                  None if constraints is None else constraints['cases'][episode])
                history.setdefault(episode, []).append(protocol.action_history(row['receipt']))
                if row['receipt'].get('save_requested'):
                    save_seen.add(episode)
            else:
                group = row['website']
                if group in seen_splits and seen_splits[group] != split:
                    raise ValueError('WEBSITE_SPLIT_OVERLAP')
                seen_splits[group] = split
                observation['history'] = [public_history(line) for line in original.get('history', [])[-4:]]
            converted = protocol.normalize(observation)
            validate_action(row['gold'], converted)
            messages = protocol.messages(converted)
            result = {**row, 'source_kind': source_kind, 'observation': converted, 'messages': messages,
                      'input_sha256': digest(messages), 'source_input_sha256': row['input_sha256'],
                      'serialization_schema': protocol.SCHEMA, 'training_ready': False}
            if json.loads(result['completion']) != result['gold']:
                raise ValueError('LABEL_CHANGED')
            result_rows.append(result)
        output = out/(split+'.jsonl')
        output.write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in result_rows), encoding='utf-8')
        report['rows'][split] = len(result_rows)
        report['data_sha256'][split] = file_hash(output)
        report['action_counts'][split] = dict(Counter(row['gold']['action'] for row in result_rows))
        report['machine_state_rows'][split] = dict(Counter(row['observation']['execution_state']['readback_status'] for row in result_rows))
        if file_hash(path) != prior:
            raise ValueError('SOURCE_MUTATED_DURING_CONVERSION')
    train = [json.loads(line) for line in (out/'train.jsonl').read_text(encoding='utf-8').splitlines()]
    dev = [json.loads(line) for line in (out/'dev.jsonl').read_text(encoding='utf-8').splitlines()]
    overlap = {row['input_sha256'] for row in train} & {row['input_sha256'] for row in dev}
    if overlap:
        raise ValueError('MESSAGE_SPLIT_OVERLAP')
    report['message_split_overlap'] = 0
    (out/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--source-kind', choices=['curriculum', 'mind2web'], required=True)
    parser.add_argument('--constraints', type=Path)
    args = parser.parse_args()
    print(json.dumps(convert(args.source, args.out, args.source_kind, args.constraints), ensure_ascii=False))
