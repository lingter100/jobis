import pytest

from modeling.form_agent.heldout_forms import restore
from modeling.form_agent.prospective_forms import QUESTIONS, definitions, prepare_case, render_case
from modeling.form_agent.scope import Slot


@pytest.mark.parametrize('target', [0, 1])
@pytest.mark.parametrize('condition', ['match-a', 'missing-answer', 'ambiguous-answer', 'missing-file'])
def test_new_candidate_metadata_and_gold_keep_authority(tmp_path, target, condition):
    case = next(c for c in definitions() if c['target_variant'] == target and c['condition'] == condition)
    data = prepare_case(tmp_path, case)
    store, plan = restore(tmp_path, data, 'http://127.0.0.1/form/test')
    catalog = store.for_slot(Slot('자기소개')).catalog()
    matching = [m for m in catalog if m['label'] == QUESTIONS[target][0]]
    assert len(matching) == (0 if condition == 'missing-answer' else 2 if condition == 'ambiguous-answer' else 1)
    if condition.startswith('match'):
        assert matching[0]['material_ref'] == data['gold']['essay']
    assert plan.target.company == case['company']
    for m in catalog:
        store.for_slot(Slot('자기소개')).verify(m['material_ref'])
        assert 'value' not in m and 'path' not in m
    foreign = {g['material_ref'] for g in data['grants'] if g['target']['company'] != case['company']}
    assert not foreign & {m['material_ref'] for m in catalog}


def test_iframe_is_an_actual_separate_document(tmp_path):
    case = next(c for c in definitions() if c['layout'] == 'iframe-shadow')
    markup = render_case(prepare_case(tmp_path, case))
    assert '<iframe title="지원서" srcdoc=' in markup
    assert 'attachShadow' in markup
    assert 'gold' not in markup
