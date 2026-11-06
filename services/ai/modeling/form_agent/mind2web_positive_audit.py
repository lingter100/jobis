"""공식 복수 정답과 원래 클릭 요소 강제 조건의 차이를 train/dev에서만 감사한다.

원본·학습·시험 파일은 바꾸지 않는다. 공식 정답 표시는 관찰 후보 생성에 넣지
않고, 후보 생성 뒤 포함 여부를 비교하는 데만 쓴다. 출력에는 원문을 담지 않는다.
"""

import argparse
import json
import re
from collections import Counter
from pathlib import Path

from .mind2web_actions import REVISION, RISK, compact_html, file_sha, rank_candidates, sha, split_for
from .web_action_audit import privacy_flags


def array_items(path, chunk_size=4 * 1024 * 1024):
    """큰 공식 JSON 배열을 한 과제씩 읽어 메모리 사용량을 제한한다."""
    decoder = json.JSONDecoder()
    with path.open(encoding='utf-8') as stream:
        buffer, eof = '', False

        def read_more():
            nonlocal buffer, eof
            chunk = stream.read(chunk_size)
            eof = not chunk
            buffer += chunk

        def whitespace():
            nonlocal buffer
            while True:
                buffer = buffer.lstrip()
                if buffer or eof:
                    return
                read_more()

        whitespace()
        if not buffer.startswith('['):
            raise ValueError('SOURCE_NOT_JSON_ARRAY')
        buffer = buffer[1:]
        first = True
        while True:
            whitespace()
            if buffer.startswith(']'):
                buffer = buffer[1:]
                whitespace()
                if buffer:
                    raise ValueError('SOURCE_TRAILING_CONTENT')
                return
            if not first:
                if not buffer.startswith(','):
                    raise ValueError('SOURCE_MISSING_SEPARATOR')
                buffer = buffer[1:]
                whitespace()
            while True:
                try:
                    value, end = decoder.raw_decode(buffer)
                    break
                except json.JSONDecodeError:
                    if eof:
                        raise ValueError('SOURCE_INVALID_JSON') from None
                    read_more()
            if not isinstance(value, dict):
                raise TypeError('SOURCE_TASK_NOT_OBJECT')
            buffer = buffer[end:]
            first = False
            yield value


def labels(action):
    """원본 주석 수와 실제 정제 HTML에 남은 공식 정답을 별도로 센다."""
    positives = action['pos_candidates']
    originals = [str(c['backend_node_id']) for c in positives if c.get('is_original_target')]
    positive_ids = {str(c['backend_node_id']) for c in positives}
    present = set(re.findall(r'backend_node_id=[\"\x27]([^\"\x27]+)[\"\x27]', action['cleaned_html']))
    valid = positive_ids & present
    if len(originals) == 1 and originals[0] in present:
        category = 'original_unique_present'
    elif not positive_ids:
        category = 'no_official_positive_in_cleaned'
    elif not valid:
        category = 'official_positive_missing_from_cleaned'
    elif len(originals) > 1:
        category = 'multiple_original_flags_with_official_positives'
    elif len(valid) == 1:
        category = 'single_official_alternative_without_original'
    else:
        category = 'multiple_official_alternatives_without_original'
    return {
        'category': category, 'original_flag_count': len(originals),
        'positive_rows': len(positives), 'unique_positive_count': len(positive_ids),
        'present_positive_count': len(valid),
        'positive_id_duplicates': len(positives) - len(positive_ids),
        'top_level_positive_count': sum(bool(c.get('is_top_level_target')) for c in positives),
    }, valid


def candidate_audit(action, task, index, valid):
    """기존 관찰/검색 정책은 그대로 사용하며 정답 집합을 입력하지 않는다."""
    elements, mapping = compact_html(action['cleaned_html'])
    ranked = rank_candidates(elements, task['confirmed_task'], task['action_reprs'][:index], limit=32)
    observation = {'goal': task['confirmed_task'], 'history': task['action_reprs'][:index][-4:],
                   'elements': ranked}
    observed = {mapping[node] for node in valid if node in mapping}
    available = [e for e in ranked if e['ref'] in observed]
    safe = [e for e in available if action['operation']['op'] != 'CLICK' or not RISK.search(e['name'])]
    flags = privacy_flags(observation)
    return {
        'observer_any_positive': bool(observed), 'observer_positive_count': len(observed),
        'rank32_any_positive': bool(available), 'rank32_positive_count': len(available),
        'privacy_flags': flags, 'all_available_positives_risky': bool(available and not safe),
        'policy_eligible_any_positive': bool(safe and not flags),
        'candidate_count': len(ranked),
        'limits': 'Structural candidate/privacy checks only; not reviewed training or live equivalence proof.',
    }


def audit(source, out):
    manifest_path = source / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    if (manifest['revision'], manifest['repository'], manifest['split']) != (REVISION, 'osunlp/Mind2Web', 'train'):
        raise ValueError('SOURCE_NOT_FIXED_OFFICIAL_TRAIN')
    out.mkdir(parents=True, exist_ok=False)
    counts = {key: Counter() for key in ('train', 'dev')}
    operations = {key: Counter() for key in counts}
    seen, skipped_tasks, source_proofs = set(), 0, []
    with (out / 'rows.jsonl').open('x', encoding='utf-8') as rows:
        for entry in manifest['files']:
            if not re.fullmatch(r'data/train/train_\d+\.json', entry['path']):
                raise ValueError('NON_TRAIN_SOURCE')
            path = source / Path(entry['path']).name
            if path.stat().st_size != entry['size'] or file_sha(path) != entry['sha256']:
                raise ValueError('SOURCE_BYTES_CHANGED')
            source_proofs.append(entry)
            for task in array_items(path):
                split = split_for(task['website'])
                # 배열의 과제 객체를 역직렬화하되 시험 과제의 actions/html/정답에는 접근하지 않는다.
                if split == 'test':
                    skipped_tasks += 1
                    continue
                counter = counts[split]
                counter['tasks'] += 1
                actions = task['actions']
                if len(actions) != len(task['action_reprs']):
                    raise ValueError('SOURCE_HISTORY_LENGTH_MISMATCH')
                for index, action in enumerate(actions):
                    identity = action['action_uid']
                    if identity in seen:
                        raise ValueError('DUPLICATE_SOURCE_ACTION')
                    seen.add(identity)
                    counter['source_actions'] += 1
                    operation = action['operation']
                    op = operation['op']
                    if op not in {'CLICK', 'TYPE', 'SELECT'}:
                        counter['unsupported_operation'] += 1
                        continue
                    if operation.get('original_op', op) != op:
                        counter['original_operation_differs'] += 1
                        continue
                    item, valid = labels(action)
                    category = item['category']
                    counter[category] += 1
                    operations[split][op + ':' + category] += 1
                    counter['rows_multiple_official_positives'] += item['unique_positive_count'] > 1
                    if category != 'original_unique_present' and valid:
                        extra = candidate_audit(action, task, index, valid)
                        item.update(extra)
                        counter['recoverable_annotation_rows'] += 1
                        for key in ('observer_any_positive', 'rank32_any_positive', 'policy_eligible_any_positive',
                                    'all_available_positives_risky'):
                            counter[key] += int(extra[key])
                        counter['privacy_flagged_recoverable'] += bool(extra['privacy_flags'])
                    item.update(split=split, operation=op, action_key_sha256=sha(identity),
                                task_key_sha256=sha(task['annotation_id']), training_eligible=False)
                    rows.write(json.dumps(item, ensure_ascii=False) + '\n')
            print(json.dumps({'completed_source_file': path.name,
                              'processed_train_dev_actions': sum(c['source_actions'] for c in counts.values())}), flush=True)
    report = {
        'schema': 'mind2web-positive-audit.v1', 'source_revision': REVISION,
        'source_manifest_sha256': file_sha(manifest_path), 'verified_files': source_proofs,
        'internal_test_tasks_skipped_before_action_access': skipped_tasks,
        'official_test_used': False, 'training_or_fixed_files_changed': False, 'model_calls': 0,
        'by_split': {k: dict(v) for k, v in counts.items()},
        'by_operation': {k: dict(v) for k, v in operations.items()},
        'rows_sha256': file_sha(out / 'rows.jsonl'), 'audit_code_sha256': file_sha(Path(__file__)),
        'official_references': {
            'labels': 'https://github.com/OSU-NLP-Group/Mind2Web/blob/main/README.md#data-fields',
            'training': 'https://github.com/OSU-NLP-Group/Mind2Web/blob/main/src/action_prediction/dataloader.py',
            'evaluation': 'https://github.com/OSU-NLP-Group/Mind2Web/blob/main/src/action_prediction/metric.py',
        },
        'interpretation': 'Official acceptable element alternatives are not contradictory labels. This audit does not prove every alternative preserves runtime effects in Jobis.',
    }
    (out / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(audit(args.source, args.out)['by_split'], ensure_ascii=False))
