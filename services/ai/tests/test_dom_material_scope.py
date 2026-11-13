"""회사·직무·현재 자료 승인 범위의 회귀 시험."""

import hashlib
from dataclasses import replace

import pytest

from modeling.form_agent.materials import Material
from modeling.form_agent.scope import Authority, Grant, ScopedMaterials, Slot, Target, metadata_hash


@pytest.fixture
def scoped():
    target = Target('owner', 'application', 'company', 'posting', 'position', 'form-r1')
    slot = Slot('step')
    value = '승인 원문\n공백 유지 😀'
    material = Material('ref', 'answer', '문항', target.owner, target.application, 'r2',
                        hashlib.sha256(value.encode()).hexdigest(), value=value, approved=True)
    grant = Grant(target, slot, material.ref, material.revision, material.sha256, metadata_hash(material))
    state = {'authority': Authority(target, (grant,))}
    store = ScopedMaterials([material], target, lambda: state['authority'])
    return store, state, slot, grant, material


@pytest.mark.parametrize('field', ['owner', 'application', 'company', 'posting', 'position', 'form_revision'])
def test_current_target_change_invalidates_existing_view(scoped, field):
    store, state, slot, _, _ = scoped
    view = store.for_slot(slot)
    assert len(view.catalog()) == 1
    state['authority'] = replace(state['authority'], target=replace(store.target, **{field: 'changed'}))
    with pytest.raises(ValueError, match='TARGET_CHANGED'):
        view.verify('ref')


@pytest.mark.parametrize('field', ['owner', 'application', 'company', 'posting', 'position', 'form_revision'])
def test_other_target_grants_are_never_candidates(scoped, field):
    store, state, slot, grant, _ = scoped
    state['authority'] = Authority(store.target, (replace(grant, target=replace(store.target, **{field: 'other'})),))
    assert store.for_slot(slot).catalog() == []
    with pytest.raises(ValueError, match='MATERIAL_NOT_AUTHORIZED'):
        store.for_slot(slot).verify('ref')


@pytest.mark.parametrize('slot', [Slot('other'), Slot('step', '경력', 'entry-1')])
def test_step_or_history_entry_is_not_shared(scoped, slot):
    store, _, _, _, _ = scoped
    assert store.for_slot(slot).catalog() == []


@pytest.mark.parametrize('change', [{'revision': 'old'}, {'sha256': '0' * 64}, {'value': 'changed'},
                                  {'label': '다른 문항'}, {'question': '다른 질문'}, {'kind': 'profile'}])
def test_stale_material_is_rejected(scoped, change):
    store, _, slot, _, material = scoped
    store.values['ref'] = replace(material, **change)
    with pytest.raises(ValueError, match='MATERIAL_CHANGED'):
        store.for_slot(slot).catalog()


def test_grant_revocation_after_catalog(scoped):
    store, state, slot, _, _ = scoped
    view = store.for_slot(slot)
    assert view.catalog()
    state['authority'] = Authority(store.target, ())
    with pytest.raises(ValueError, match='MATERIAL_NOT_AUTHORIZED'):
        view.verify('ref')


def test_duplicate_grant_is_not_ambiguous_authority(scoped):
    store, state, slot, grant, _ = scoped
    state['authority'] = Authority(store.target, (grant, grant))
    with pytest.raises(ValueError, match='DUPLICATE_GRANT'):
        store.for_slot(slot).catalog()
