"""실행·저장·새 연결 검증이 끝난 합성 이력에서 제품 자료 선택 감독을 분리한다.

행동 로그의 selector 요청은 원래 기록되지 않았다. 따라서 이것은 정확한 요청
복제가 아니라 생성 스키마·관찰·영수증을 대조한 제품 계약용 재구성이다. 원문은
검증 중 메모리에서만 읽고 출력에는 설명과 길이, 근거 해시만 남긴다.
"""

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

from app.ai.material_selection_protocol import messages, validate_selection


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def file_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def lines(path):
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]


def schema_materials(case, assets, fallback_assets=None):
    """기존 resources()의 순서를 읽기만 재구성한다. 파일 생성기를 호출하지 않는다."""
    labels = {'a': case['config']['labelA'], 'b': case['config']['labelB'],
              'region': '거주 지역', 'date': '시작일', 'proof': '증빙 자료 추가',
              'activity-0': '활동 1 이름', 'activity-1': '활동 2 이름', 'essay': '활동 경험과 배운 점'}
    result = []

    def add(key, label, value=None, kind='profile', media=None, purpose=None, payload=None):
        ref = 'm-'+digest([case['id'], key])[:20]
        source = str(value).encode() if payload is None else payload
        result.append({'source_ref': ref, 'source_key': key,
                       'source_sha256': hashlib.sha256(source).hexdigest(),
                       'kind': kind, 'label': label, 'question': label if kind == 'answer' else None,
                       'application': 'selected', 'boolean': None,
                       'characters': len(value) if isinstance(value, str) else None,
                       'utf16_units': len(value.encode('utf-16-le'))//2 if isinstance(value, str) else None,
                       'media_type': media, **({'purpose': purpose.upper()} if purpose else {})})

    for key, value in case['base_expected'].items():
        add(key, labels[key], value, 'answer' if key == 'essay' else 'profile')
    for key in case['provided_files']:
        photo = key == 'photo'
        topic = case['file_topics'][key]
        ref = 'm-'+digest([case['id'], key])[:20]
        filename = ref+('.jpg' if photo else '.pdf')
        path = assets/filename
        if not path.is_file() and fallback_assets is not None:
            path = fallback_assets/filename
        require(path.is_file(), 'ORIGINAL_SYNTHETIC_ATTACHMENT_MISSING')
        add(key, topic['label'], kind='file', media='image/jpeg' if photo else 'application/pdf',
            purpose=topic['key'], payload=path.read_bytes())
    for key, value in case['complex_expected'].items():
        if value == '':
            continue
        _, index, name = key.split('-')
        add(key, f"이력 {int(index)+1} {case['complex_labels'][name]}", value)
    require(len({m['source_ref'] for m in result}) == len(result), 'DUPLICATE_SCHEMA_MATERIAL')
    return result


def validate_outcome(case, result):
    require(case['split'] in {'train', 'dev'} and case['family'] != 'archive', 'EVALUATION_SOURCE_FORBIDDEN')
    require(result['id'] == case['id'] and result['split'] == case['split']
            and result['family'] == case['family'], 'EPISODE_IDENTITY_CHANGED')
    require(result.get('synthetic_only') is True and result.get('status') == 'verified'
            and result.get('save_verified') is True and result.get('final_submission_requests') == 0,
            'EPISODE_NOT_VERIFIED')
    fresh = result.get('fresh_readback', {})
    require(fresh.get('verified') is True and fresh.get('write_requests') == 0
            and isinstance(fresh.get('state_sha256'), str) and len(fresh['state_sha256']) == 64,
            'FRESH_READBACK_NOT_VERIFIED')


def product_projection(element, catalog):
    """WebActionMaterialResolver.choose의 제품 후보·필드 형식. 원문/동작은 없다."""
    file = element['type'] == 'file'
    long_text = element['tag'] == 'textarea' or element['tag'] == 'div' and element['role'] == 'textbox'
    selected = [m for m in catalog if (m['kind'] == 'file' if file else
                m['kind'] == 'profile' or long_text and m['kind'] == 'answer')
                and (m['utf16_units'] is None or element.get('max_length') is None
                     or m['utf16_units'] <= element['max_length'])]
    require(0 < len(selected) <= 40, 'PRODUCT_CANDIDATE_BATCH_UNSUPPORTED')
    kind = ('file' if file else 'select' if element['tag'] == 'select' or element['role'] == 'combobox'
            else 'textarea' if element['tag'] == 'textarea' else 'input')
    field = {'kind': kind, 'label': ((element.get('context') or '')+'\n'+element['name']).strip(),
             'required': bool(element.get('required')), 'max_length': element.get('max_length'), 'accept': ''}
    candidates, aliases = [], {}
    for index, material in enumerate(selected):
        alias = 'r'+str(index)
        aliases[material['source_ref']] = alias
        candidates.append({'material_ref': alias, **{key: value for key, value in material.items()
                          if key not in {'source_ref', 'source_key', 'source_sha256'}}})
    return field, candidates, aliases


def project_row(case, result, source, catalog):
    require(source.get('synthetic_only') is True and source.get('step_verified') is True
            and source.get('outcome_verified') is True, 'STEP_NOT_VERIFIED')
    require(source['episode'] == case['id'] and source['split'] == case['split']
            and source['family'] == case['family'] and source['schema_sha256'] == digest(case)
            and source['outcome_sha256'] == digest(result), 'STEP_PROOF_CHANGED')
    require(source['input_sha256'] == digest(source['messages']), 'SOURCE_INPUT_CHANGED')
    action, receipt = source['gold'], source['receipt']
    if action['action'] not in {'fill', 'select', 'check', 'upload'}:
        return None
    require(receipt.get('verified') is True and receipt['action'] == action['action'], 'RECEIPT_NOT_VERIFIED')
    targets = [e for e in source['observation']['elements'] if e['ref'] == action['element_ref']]
    require(len(targets) == 1, 'TARGET_NOT_UNIQUE')
    element = targets[0]
    require(receipt['label'] == element['name'] and receipt['context'] == element['context'], 'FIELD_RECEIPT_CHANGED')
    materials = [m for m in catalog if m['source_ref'] == receipt['material_ref']]
    require(len(materials) == 1, 'SCHEMA_MATERIAL_UNKNOWN')
    material = materials[0]
    require(receipt['sha256'] == material['source_sha256']
            and receipt['material_label'] == material['label'], 'MATERIAL_RECEIPT_CHANGED')
    key = material['source_key']
    if key.startswith('complex-'):
        _, index, name = key.split('-')
        require(element['context'] == f'이력 {int(index)+1}'
                and element['name'] == case['complex_labels'][name], 'REPEATED_ROW_CONTEXT_CHANGED')
    elif key in {'photo', 'document'}:
        require(element['name'] == case['file_labels'][key] and receipt.get('file_input_verified') is True,
                'FILE_TARGET_CHANGED')
    else:
        expected_name = material['label'] + (' (500자 이내)' if key == 'essay' else '')
        require(element['name'] == expected_name, 'SCHEMA_TARGET_LABEL_CHANGED')
    field, candidates, aliases = product_projection(element, catalog)
    require(material['source_ref'] in aliases, 'GOLD_NOT_ELIGIBLE')
    gold = aliases[material['source_ref']]
    request = messages(field, candidates)
    completion = json.dumps({'material_ref': gold}, ensure_ascii=False, separators=(',', ':'))
    require(validate_selection(json.loads(completion), candidates) == gold, 'TARGET_INVALID')
    return {'id': 'material-'+source['id'], 'episode': case['id'], 'family': case['family'],
            'split': case['split'], 'condition': 'repeated_context' if key.startswith('complex-') else 'complex_flow',
            'field': field, 'candidates': candidates, 'gold': gold, 'messages': request, 'completion': completion,
            'input_sha256': digest(request), 'synthetic_only': True, 'replay_verified': True,
            'source_kind': 'verified_complex_material_projection', 'source_row_id': source['id'],
            'source_row_sha256': digest(source), 'schema_sha256': digest(case), 'outcome_sha256': digest(result),
            'receipt_sha256': digest(receipt), 'source_material_ref': material['source_ref'],
            'source_material_sha256': material['source_sha256'], 'schema_field_key': key,
            'actual_selector_request_recorded': False, 'product_projection': 'material-match.v1',
            'alias_sources': {alias: ref for ref, alias in aliases.items()}}


def audit_rows(rows, base=None):
    """중복을 수량으로 부풀리지 않고 분할 교차와 상충 정답은 거절한다."""
    seen, clean, duplicates = {}, {'train': [], 'dev': []}, []
    grouped = {}
    for row in rows:
        grouped.setdefault(row['input_sha256'], []).append(row)
    quarantine = []
    families = {split: {r['family'] for r in rows if r['split'] == split} for split in clean}
    require(not families['train'] & families['dev'], 'FAMILY_SPLIT_LEAKAGE')
    for key, copies in grouped.items():
        require(len({r['completion'] for r in copies}) == 1, 'DUPLICATE_TARGET_CONFLICT')
        if len({r['split'] for r in copies}) > 1:
            quarantine.extend({'id': r['id'], 'split': r['split'], 'input_sha256': key,
                               'reason': 'identical_request_in_train_and_dev'} for r in copies)
            continue
        row = copies[0]
        seen[key] = row
        clean[row['split']].append(row)
        duplicates.extend({'id': r['id'], 'retained_id': row['id'], 'input_sha256': key} for r in copies[1:])
    base_audit = None
    if base is not None:
        from .match_evaluate import load_rows
        from .selection_train import validate_training_rows
        old = {split: load_rows(base, split) for split in clean}
        validate_training_rows(old['train'], old['dev'])
        overlaps = []
        for split, old_rows in old.items():
            require(not {r['family'] for r in old_rows} & families['dev' if split == 'train' else 'train'],
                    'BASE_FAMILY_SPLIT_LEAKAGE')
            for row in old_rows:
                if row['input_sha256'] in seen:
                    match = seen[row['input_sha256']]
                    require(row['split'] == match['split'], 'BASE_INPUT_SPLIT_LEAKAGE')
                    require(row['completion'] == match['completion'], 'BASE_TARGET_CONFLICT')
                    overlaps.append({'base_id': row['id'], 'new_id': match['id']})
        base_audit = {'rows': {s: len(v) for s, v in old.items()}, 'exact_input_overlaps': overlaps,
                      'data_sha256': {s: file_hash(base/(s+'.jsonl')) for s in old}, 'combined': False}
    return clean, duplicates, quarantine, base_audit


def build(source, out, base=None, reuse=None):
    require(not out.exists(), 'OUTPUT_EXISTS')
    manifest, report = load(source/'manifest.json'), load(source/'report.json')
    require(report.get('schema') == 'complex-action-curriculum.v1' and report.get('synthetic_only') is True
            and report.get('fixed_test_read') is False and report.get('final_submission_requests') == 0,
            'SOURCE_SCOPE_INVALID')
    for name, expected in manifest['source_sha256'].items():
        require(file_hash(source/'source-snapshot'/name) == expected, 'SOURCE_SNAPSHOT_CHANGED')
    reused_cases = {}
    if report.get('reused_episodes'):
        require(reuse is not None, 'ORIGINAL_REUSED_SOURCE_REQUIRED')
        for name in ('manifest', 'report'):
            require(file_hash(reuse/(name+'.json')) == report['reused_'+name+'_sha256'], 'REUSED_SOURCE_CHANGED')
        reused_cases = {c['id']: c for c in load(reuse/'manifest.json')['cases']}
    cases = {c['id']: c for c in manifest['cases']}
    require(len(cases) == len(manifest['cases']) == report['verified_episodes'] == report['episodes'],
            'EPISODE_COUNT_CHANGED')
    rows, episode_counts, source_counts = [], Counter(), Counter()
    for split in ('train', 'dev'):
        path = source/(split+'.jsonl')
        require(file_hash(path) == report['data_sha256'][split], 'SOURCE_DATA_CHANGED')
        source_rows = lines(path)
        require(len(source_rows) == report['rows'][split], 'SOURCE_COUNT_CHANGED')
        episodes = {}
        for row in source_rows:
            require(row['split'] == split and row['episode'] in cases, 'SOURCE_SPLIT_CHANGED')
            episodes.setdefault(row['episode'], []).append(row)
        for case_id, verified in episodes.items():
            case = cases[case_id]
            folder = source/'episodes'/case_id
            result = load(folder/'result.json')
            validate_outcome(case, result)
            require(verified == lines(folder/'verified.jsonl') and len(verified) == result['actions'],
                    'EPISODE_STEPS_CHANGED')
            require(len({r['id'] for r in verified}) == len(verified), 'DUPLICATE_STEP')
            if case_id in reused_cases:
                require(case == reused_cases[case_id], 'REUSED_CASE_CHANGED')
            catalog = schema_materials(case, source/'assets', reuse/'assets' if case_id in reused_cases else None)
            for row in verified:
                item = project_row(case, result, row, catalog)
                if item:
                    rows.append(item)
                    source_counts[split] += 1
            episode_counts[split] += 1
    require(sum(episode_counts.values()) == len(cases), 'EPISODE_MISSING')
    clean, duplicates, quarantine, base_audit = audit_rows(rows, base)
    from .selection_train import validate_training_rows
    validate_training_rows(clean['train'], clean['dev'])
    out.mkdir(parents=True)
    for split, values in clean.items():
        (out/(split+'.jsonl')).write_text(''.join(json.dumps(r, ensure_ascii=False)+'\n' for r in values), encoding='utf-8')
    summary = {'schema': 'dom-selection-data.v1', 'source_kind': 'verified_complex_material_projection',
               'synthetic_only': True, 'replay_verified': True, 'actual_selector_request_recorded': False,
               'product_projection': 'material-match.v1', 'source_scope': 'train/dev only',
               'source_sha256': {'manifest': file_hash(source/'manifest.json'), 'report': file_hash(source/'report.json'),
                                 'converter': file_hash(Path(__file__))},
               'episodes': dict(episode_counts), 'verified_material_steps': dict(source_counts),
               'rows': {s: len(v) for s, v in clean.items()},
               'data_sha256': {s: file_hash(out/(s+'.jsonl')) for s in clean},
               'same_split_duplicates_removed': len(duplicates), 'base_audit': base_audit,
               'cross_split_rows_quarantined': len(quarantine),
               'coverage': {s: dict(Counter(r['condition'] for r in v)) for s, v in clean.items()},
               'families': {s: sorted({r['family'] for r in v}) for s, v in clean.items()},
               'negative_rows': 0, 'actual_tokenizer_checked': False, 'training_ready': False,
               'browser_runs': 0, 'model_runs': 0, 'gpu_runs': 0, 'fixed_test_read': False,
               'limitations': ['Selector payload reconstructed, not an originally recorded HTTP request.',
                               'Positive schema supervision only; no invented abstention targets.',
                               'No school-search option or multiple-file positive supervision.',
                               'Product field uses combined context/name, empty accept, rN aliases.',
                               'Original Python field had separate group/description and different candidate filtering.',
                               'No model accuracy or new-browser result is claimed.']}
    (out/'report.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    (out/'duplicates.json').write_text(json.dumps(duplicates, ensure_ascii=False, indent=2), encoding='utf-8')
    (out/'quarantine.json').write_text(json.dumps(quarantine, ensure_ascii=False, indent=2), encoding='utf-8')
    return summary


def combine(base, supplement, out):
    """기존 두 자료의 행과 분할을 그대로 보존해 새 경로에만 합친다."""
    from .match_evaluate import load_rows
    from .selection_train import validate_training_rows

    require(not out.exists(), 'OUTPUT_EXISTS')
    report = load(supplement/'report.json')
    require(report.get('source_kind') == 'verified_complex_material_projection'
            and report.get('actual_selector_request_recorded') is False
            and report.get('fixed_test_read') is False, 'SUPPLEMENT_PROVENANCE_INVALID')
    parts = {name: {split: load_rows(root, split) for split in ('train', 'dev')}
             for name, root in (('base', base), ('supplement', supplement))}
    for splits in parts.values():
        validate_training_rows(splits['train'], splits['dev'])
    merged = {split: parts['base'][split]+parts['supplement'][split] for split in ('train', 'dev')}
    validate_training_rows(merged['train'], merged['dev'])
    require(len({r['id'] for rows in merged.values() for r in rows}) == sum(map(len, merged.values())),
            'COMBINED_DUPLICATE_ID')
    out.mkdir(parents=True)
    # 원래 행을 직렬화하지도 않는다. 원본 바이트를 잇기 때문에 출처·근거가 보존된다.
    for split in merged:
        raw = (base/(split+'.jsonl')).read_bytes()
        extra = (supplement/(split+'.jsonl')).read_bytes()
        require(raw.endswith(b'\n') and extra.endswith(b'\n'), 'SOURCE_JSONL_NEWLINE_REQUIRED')
        (out/(split+'.jsonl')).write_bytes(raw+extra)
    summary = {'schema': 'dom-selection-data.v1', 'synthetic_only': True, 'replay_verified': True,
               'source_kind': 'base_and_verified_complex_material_projection',
               'rows': {split: len(rows) for split, rows in merged.items()},
               'data_sha256': {split: file_hash(out/(split+'.jsonl')) for split in merged},
               'sources': {name: {'report_sha256': file_hash(root/'report.json'),
                                  'rows': {s: len(v) for s, v in parts[name].items()},
                                  'data_sha256': {s: file_hash(root/(s+'.jsonl')) for s in merged}}
                           for name, root in (('base', base), ('supplement', supplement))},
               'original_row_bytes_preserved': True, 'split_reassignment': 0, 'exact_duplicates': 0,
               'supplement_actual_selector_request_recorded': False,
               'supplement_product_projection': 'material-match.v1', 'fixed_test_read': False,
               'actual_tokenizer_checked': False, 'training_ready': False,
               'gpu_runs': 0, 'model_runs': 0, 'browser_runs': 0,
               'limitations': ['New positive material labels come from verified schema/receipts, not model judgement.',
                               'Supplement reconstructs product requests; original selector HTTP requests were not logged.',
                               'No independent real-site or model accuracy claim; tokenizer check still required.']}
    (out/'report.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    return summary


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--source', type=Path)
    mode.add_argument('--combine-existing', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--base', type=Path)
    parser.add_argument('--reuse-source', type=Path)
    args = parser.parse_args()
    if args.combine_existing:
        require(args.base is not None, 'BASE_REQUIRED')
        result = combine(args.base, args.combine_existing, args.out)
    else:
        result = build(args.source, args.out, args.base, args.reuse_source)
    print(json.dumps(result, ensure_ascii=False, indent=2))
