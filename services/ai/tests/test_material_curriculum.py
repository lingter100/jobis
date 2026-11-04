"""자료 선택 감독은 실제 원문 관계·그룹·저장 증거에서만 얻는다."""

import copy
import json

import pytest

from modeling.form_agent.material_curriculum import (
    audit_rows,
    combine,
    digest,
    file_hash,
    product_projection,
    project_row,
    schema_materials,
    validate_outcome,
)


def fixture(tmp_path):
    case = {'id': 'synthetic-education', 'family': 'education', 'split': 'train',
            'config': {'labelA': '학교', 'labelB': '전공'}, 'provided_files': [],
            'base_expected': {'a': '가상학교', 'b': '가상전공', 'essay': '기존 승인 답변'},
            'complex_expected': {'complex-0-detail': '첫 번째 전공', 'complex-1-detail': '두 번째 전공'},
            'complex_labels': {'detail': '전공'}}
    catalog = schema_materials(case, tmp_path)
    result = {'id': case['id'], 'family': case['family'], 'split': 'train', 'status': 'verified',
              'synthetic_only': True, 'save_verified': True, 'final_submission_requests': 0,
              'fresh_readback': {'verified': True, 'state_sha256': 'a'*64, 'write_requests': 0}}
    material = catalog[-1]
    element = {'ref': 'e7', 'tag': 'textarea', 'role': '', 'name': '전공', 'type': 'textarea',
               'context': '이력 2', 'required': True, 'max_length': None}
    source = {'id': 'synthetic-education:4', 'episode': case['id'], 'family': 'education', 'split': 'train',
              'synthetic_only': True, 'step_verified': True, 'outcome_verified': True,
              'schema_sha256': digest(case), 'outcome_sha256': digest(result),
              'messages': [{'role': 'user', 'content': '행동 관찰'}],
              'gold': {'action': 'fill', 'element_ref': 'e7'}, 'observation': {'elements': [element]},
              'receipt': {'action': 'fill', 'verified': True, 'label': '전공', 'context': '이력 2',
                          'material_ref': material['source_ref'], 'material_label': material['label'],
                          'sha256': material['source_sha256'], 'value': '두 번째 전공'}}
    source['input_sha256'] = digest(source['messages'])
    return case, result, source, catalog


def test_product_alias_and_repeated_context_preserve_original_relation(tmp_path):
    case, result, source, catalog = fixture(tmp_path)
    row = project_row(case, result, source, catalog)
    assert row['field'] == {'kind': 'textarea', 'label': '이력 2\n전공',
                            'required': True, 'max_length': None, 'accept': ''}
    assert row['gold'] == 'r4'
    assert row['alias_sources'][row['gold']] == source['receipt']['material_ref']
    assert {m['kind'] for m in row['candidates']} == {'profile', 'answer'}
    encoded = json.dumps(row, ensure_ascii=False)
    for text in ('가상학교', '가상전공', '두 번째 전공', '기존 승인 답변'):
        assert text not in encoded
    assert row['actual_selector_request_recorded'] is False


def test_swapped_repeated_group_rejected_even_if_receipt_agrees(tmp_path):
    case, result, source, catalog = fixture(tmp_path)
    source['observation']['elements'][0]['context'] = '이력 1'
    source['receipt']['context'] = '이력 1'
    with pytest.raises(ValueError, match='REPEATED_ROW_CONTEXT_CHANGED'):
        project_row(case, result, source, catalog)


@pytest.mark.parametrize('key,value', [('step_verified', False), ('outcome_verified', False),
                                      ('synthetic_only', False)])
def test_unverified_step_rejected(tmp_path, key, value):
    case, result, source, catalog = fixture(tmp_path)
    source[key] = value
    with pytest.raises(ValueError, match='STEP_NOT_VERIFIED'):
        project_row(case, result, source, catalog)


def test_changed_original_and_outcome_rejected(tmp_path):
    case, result, source, catalog = fixture(tmp_path)
    source['receipt']['sha256'] = 'b'*64
    with pytest.raises(ValueError, match='MATERIAL_RECEIPT_CHANGED'):
        project_row(case, result, source, catalog)
    result['fresh_readback']['verified'] = False
    with pytest.raises(ValueError, match='FRESH_READBACK_NOT_VERIFIED'):
        validate_outcome(case, result)


def test_test_split_never_enters_converter(tmp_path):
    case, result, _, _ = fixture(tmp_path)
    case['split'] = 'test'
    with pytest.raises(ValueError, match='EVALUATION_SOURCE_FORBIDDEN'):
        validate_outcome(case, result)


def test_product_eligibility_limit_and_input_type(tmp_path):
    _, _, source, catalog = fixture(tmp_path)
    element = source['observation']['elements'][0]
    element.update(tag='input', type='text', max_length=5)
    _, candidates, _ = product_projection(element, catalog)
    assert all(item['kind'] == 'profile' and item['utf16_units'] <= 5 for item in candidates)


def test_duplicate_requests_quarantined_without_moving_split(tmp_path):
    case, result, source, catalog = fixture(tmp_path)
    row = project_row(case, result, source, catalog)
    duplicate = {**copy.deepcopy(row), 'id': 'duplicate'}
    dev = {**copy.deepcopy(row), 'id': 'dev', 'split': 'dev', 'family': 'grant'}
    clean, duplicates, quarantine, _ = audit_rows([row, duplicate, dev])
    assert clean == {'train': [], 'dev': []}
    assert not duplicates
    assert len(quarantine) == 3
    assert {r['split'] for r in quarantine} == {'train', 'dev'}
    clean, duplicates, quarantine, _ = audit_rows([row, duplicate])
    assert len(clean['train']) == len(duplicates) == 1
    assert not quarantine


def test_conflicting_target_is_not_silently_deduplicated(tmp_path):
    case, result, source, catalog = fixture(tmp_path)
    row = project_row(case, result, source, catalog)
    conflict = {**copy.deepcopy(row), 'id': 'conflict', 'completion': '{"material_ref":"r0"}'}
    with pytest.raises(ValueError, match='DUPLICATE_TARGET_CONFLICT'):
        audit_rows([row, conflict])


def test_combination_preserves_source_bytes_and_checks_duplicate_input(tmp_path):
    from app.ai.material_selection_protocol import messages

    case, result, source, catalog = fixture(tmp_path)
    template = project_row(case, result, source, catalog)
    folders = [tmp_path/'base', tmp_path/'supplement']
    for index, folder in enumerate(folders):
        folder.mkdir()
        for split in ('train', 'dev'):
            row = copy.deepcopy(template)
            row.update(id=f'{index}-{split}', split=split, family='education' if split == 'train' else 'grant')
            row['field']['label'] = f'그룹 {index} {split}\n전공'
            row['messages'] = messages(row['field'], row['candidates'])
            row['input_sha256'] = digest(row['messages'])
            (folder/(split+'.jsonl')).write_text(json.dumps(row, ensure_ascii=False)+'\n', encoding='utf-8')
        report = {'schema': 'dom-selection-data.v1', 'rows': {'train': 1, 'dev': 1},
                  'data_sha256': {s: file_hash(folder/(s+'.jsonl')) for s in ('train', 'dev')},
                  'synthetic_only': True, 'replay_verified': True, 'fixed_test_read': False,
                  'source_kind': 'verified_complex_material_projection', 'actual_selector_request_recorded': False}
        (folder/'report.json').write_text(json.dumps(report), encoding='utf-8')
    out = tmp_path/'combined'
    report = combine(*folders, out)
    assert report['rows'] == {'train': 2, 'dev': 2}
    for split in ('train', 'dev'):
        assert (out/(split+'.jsonl')).read_bytes() == b''.join((p/(split+'.jsonl')).read_bytes() for p in folders)
    with pytest.raises(ValueError, match='OUTPUT_EXISTS'):
        combine(*folders, out)
    with pytest.raises(ValueError, match='TRAINING_INPUT_INVALID'):
        combine(folders[1], folders[1], tmp_path/'duplicate')
    assert not (tmp_path/'duplicate').exists()
