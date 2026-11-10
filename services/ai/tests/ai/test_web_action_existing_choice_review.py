import copy, hashlib, json
import pytest
from app.ai.web_action_protocol import existing_choice_review_messages, validate_action
from app.ai.web_action_formatter import messages_for_model


def observation():
    e = {'ref': 'e11', 'tag': 'button', 'role': 'radio', 'name': '졸업', 'context': '학력 졸업상태',
         'type': 'button', 'disabled': False, 'checked': True, 'valuePresent': True, 'stateSha256': 'a'*64}
    p = {'event': 'verified_progress', 'overflow': False, 'whole_form_complete': False, 'omitted_fields': 40,
         'fields': [{'ref': e['ref'], 'status': 'existing_unverified', 'scope': 's1', 'record': 'g1'}],
         'confirmed_ref_mask': '0', 'snapshot_sha256': hashlib.sha256(json.dumps(
             [[*(e.get(k) or '' for k in ('ref', 'tag', 'role', 'name', 'context', 'type')), e['stateSha256']]],
             ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()}
    return {'schema_version': 'web-action.model-observation.v3', 'goal': 'Use originals', 'elements': [e],
            'materials': [{'material_ref': 'r1', 'kind': 'profile', 'label': '학력 졸업 상태'}],
            'history': [json.dumps(p), json.dumps({'event': 'validation_feedback', 'result': 'existing_choice_requires_comparison', 'ref': e['ref'], 'write_dispatched': False})],
            'execution_state': {'save_status': 'not_requested', 'readback_status': 'not_checked'}}


def test_selected_option_review_keeps_original_observation_and_requires_source_comparison(monkeypatch):
    monkeypatch.setenv('WEB_ACTION_MODEL_FORMAT', 'v3')
    value = observation(); before = copy.deepcopy(value)
    result = messages_for_model('current-model', value)
    assert json.loads(result[1]['content'])['phase'] == 'existing_choice_source_review'
    assert 'without clicking or changing it' in result[0]['content'] and value == before
    assert validate_action({'action': 'check', 'element_ref': 'e11'}, value)['action'] == 'check'


@pytest.mark.parametrize('change', ['unchecked', 'disabled', 'stale', 'consent', 'missing_material', 'wrong_ref', 'write', 'confirmed', 'saved'])
def test_uncertain_or_unapproved_choice_never_enters_review(change):
    value = observation()
    if change == 'unchecked': value['elements'][0]['checked'] = False
    elif change == 'disabled': value['elements'][0]['disabled'] = True
    elif change in {'stale', 'consent'}: value['elements'][0]['name'] = '다른 선택' if change == 'stale' else '개인정보 동의'
    elif change == 'missing_material': value['materials'] = []
    elif change in {'wrong_ref', 'write'}:
        f = json.loads(value['history'][-1]); f['ref' if change == 'wrong_ref' else 'write_dispatched'] = 'e0' if change == 'wrong_ref' else True
        value['history'][-1] = json.dumps(f)
    elif change == 'confirmed':
        p = json.loads(value['history'][0]); p['fields'][0]['status'] = 'confirmed'; value['history'][0] = json.dumps(p)
    else: value['execution_state']['save_status'] = 'acknowledged'
    assert existing_choice_review_messages(value) is None


def test_same_verified_record_limits_comparison_metadata_without_marking_ambiguous_as_confirmed():
    value=observation();p=json.loads(value['history'][0]);p['fields'][0]['status']='ambiguous';value['history'][0]=json.dumps(p)
    value['materials']=[{'material_ref':'r1','kind':'profile','label':'학력 · 주간·야간 [승인 이력 묶음 g1]'},
                        {'material_ref':'r2','kind':'profile','label':'학력 · 전공 구분 [승인 이력 묶음 g1]'},
                        {'material_ref':'r3','kind':'profile','label':'학력 · 주간·야간 [승인 이력 묶음 g2]'}]
    before=copy.deepcopy(value);result=existing_choice_review_messages(value)
    assert json.loads(result[1]['content'])['materials']==value['materials'][:2]
    assert value==before
    p['fields'][0]['record']='g4';value['history'][0]=json.dumps(p)
    assert json.loads(existing_choice_review_messages(value)[1]['content'])['materials']==value['materials']


def test_bound_caption_match_keeps_duplicates_and_never_uses_another_record():
    value=observation();value['elements'][0]['context']='학력 1 전공 1 주간야간'
    e=value['elements'][0];p=json.loads(value['history'][0]);p['snapshot_sha256']=hashlib.sha256(json.dumps(
        [[*(e.get(k) or '' for k in ('ref','tag','role','name','context','type')),e['stateSha256']]],ensure_ascii=False,separators=(',',':')).encode()).hexdigest();value['history'][0]=json.dumps(p)
    value['materials']=[{'material_ref':'r1','kind':'profile','label':'학력 · 원본 · 주간·야간 [승인 이력 묶음 g1]'},
                        {'material_ref':'r2','kind':'profile','label':'학력 · 원본 · 전공 구분 [승인 이력 묶음 g1]'},
                        {'material_ref':'r3','kind':'profile','label':'학력 · 원본 · 주간·야간 [승인 이력 묶음 g2]'}]
    assert json.loads(existing_choice_review_messages(value)[1]['content'])['materials']==value['materials'][:1]
    value['materials'].append({**value['materials'][0],'material_ref':'r4'})
    assert len(json.loads(existing_choice_review_messages(value)[1]['content'])['materials'])==3
