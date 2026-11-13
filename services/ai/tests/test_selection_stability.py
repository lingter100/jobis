"""임시 참조의 승인 범위 보존과 독립 변형 시험."""

import copy

import pytest

from modeling.form_agent.reference_encoding import ShortReferenceMatcher
from modeling.form_agent.selection_stability import perturb


def test_short_references_roundtrip_without_source_mutation():
    items = [{'material_ref': 'opaque-abc', 'label': '지원 동기'}, {'material_ref': 'opaque-def', 'label': '성적증명서'}]
    before = copy.deepcopy(items)
    class Delegate:
        calls = ()
        def select(self, field, candidates):
            assert field == {'label': '문항'}
            assert candidates == [{**items[0], 'material_ref': 'r0'}, {**items[1], 'material_ref': 'r1'}]
            return 'r1'
    matcher = ShortReferenceMatcher(Delegate())
    assert matcher.select({'label': '문항'}, items) == 'opaque-def'
    assert items == before
    assert matcher.calls is matcher.delegate.calls


@pytest.mark.parametrize('answer', [None, 'outside'])
def test_short_reference_cannot_expand_authority(answer):
    class Delegate:
        def select(self, *_):
            return answer
    matcher = ShortReferenceMatcher(Delegate())
    if answer is None:
        assert matcher.select({}, [{'material_ref': 'a'}]) is None
    else:
        with pytest.raises(ValueError, match='TEMPORARY_REFERENCE_UNKNOWN'):
            matcher.select({}, [{'material_ref': 'a'}])


def test_duplicate_original_references_rejected_before_model_call():
    class NoCall:
        def select(self, *_):
            pytest.fail('중복 승인 ID는 모델 전 차단')
    with pytest.raises(ValueError, match='CANDIDATE_REFERENCE_INVALID'):
        ShortReferenceMatcher(NoCall()).select({}, [{'material_ref': 'a'}, {'material_ref': 'a'}])


@pytest.mark.parametrize('mode', ['repeat', 'order', 'ids', 'both'])
def test_perturbation_preserves_content_and_semantic_identity(mode):
    row = {'id': 'example', 'candidates': [{'material_ref': f'a{i}', 'label': str(i)} for i in range(5)]}
    before = copy.deepcopy(row)
    candidates, reverse = perturb(row, mode, 214)
    restored = [{**c, 'material_ref': reverse[c['material_ref']]} for c in candidates]
    assert sorted(restored, key=lambda c: c['material_ref']) == row['candidates']
    assert row == before
    assert perturb(row, mode, 214) == (candidates, reverse)
    if mode == 'repeat':
        assert candidates == row['candidates']
    if mode == 'ids':
        assert [c['label'] for c in candidates] == [c['label'] for c in row['candidates']]
