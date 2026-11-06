"""미학습 양식 동결·권한·중복 검사."""

import json

import pytest

from modeling.form_agent.heldout_forms import build, definitions, load, prepare, restore


def test_holdout_definition_counts():
    cases = definitions()
    assert len(cases) == len({c['id'] for c in cases}) == 30
    assert sum(c['condition'].startswith('match') for c in cases) == 12
    assert {c['layout'] for c in cases} == {'grid-tabs', 'accordion', 'shadow-dialog'}


@pytest.mark.parametrize('condition', ['match-a', 'match-b', 'missing-answer', 'ambiguous-answer', 'missing-file'])
def test_gold_and_candidates_remain_separate(tmp_path, condition):
    case = next(c for c in definitions() if c['condition'] == condition)
    data = prepare(tmp_path, case)
    store, plan = restore(tmp_path, data, 'http://127.0.0.1/form/test')
    assert plan.target == store.target
    assert len(plan.steps) == 3
    from modeling.form_agent.scope import Slot
    catalog = store.for_slot(Slot('자기소개')).catalog()
    assert all('value' not in m and 'path' not in m and 'gold' not in m for m in catalog)
    foreign = next(g['material_ref'] for g in data['grants'] if g['target']['company'] != case['company'])
    assert foreign not in {m['material_ref'] for m in catalog}
    if condition in {'missing-answer', 'ambiguous-answer'}:
        assert data['gold']['essay'] is None
    if condition == 'missing-file':
        assert data['gold']['portfolio'] is None


def test_frozen_bundle_tamper_rejected(tmp_path):
    source = tmp_path / 'prior'
    source.mkdir()
    for split in ('train', 'dev', 'test'):
        (source / (split + '.jsonl')).write_text(json.dumps({'field': {'label': '이전 문구'}}) + '\n', encoding='utf-8')
    target = tmp_path / 'frozen'
    manifest = build(target, source)
    assert manifest['prior_train_count'] == 1
    assert load(target)['training_data_hashes'] == manifest['training_data_hashes']
    path = target / manifest['cases'][0]['id'] / 'form.html'
    path.write_text('changed', encoding='utf-8')
    with pytest.raises(ValueError, match='HELDOUT_CHANGED'):
        load(target)


def test_prior_field_overlap_blocks_freeze(tmp_path):
    source = tmp_path / 'prior'
    source.mkdir()
    for split in ('train', 'dev', 'test'):
        (source / (split + '.jsonl')).write_text(json.dumps({'field': {'label': '지원서에 표시할 본인의 성함'}},
                                                          ensure_ascii=False) + '\n', encoding='utf-8')
    with pytest.raises(ValueError, match='PRIOR_EVALUATION_LABEL_OVERLAP'):
        build(tmp_path / 'frozen', source)
