import copy,hashlib,json
import pytest
from app.ai.web_action_protocol import independent_file_review_messages,validate_action,file_review_candidates
from app.ai.web_action_formatter import messages_for_model

def observation():
    element={'ref':'e11','tag':'input','role':'','name':'증명사진','context':'','type':'file','disabled':False,'valuePresent':False,'stateSha256':'a'*64,'accept':['image/png','image/jpeg']}
    rows=[[*(element.get(k) or '' for k in ('ref','tag','role','name','context','type')),element['stateSha256']]]
    progress={'event':'verified_progress','whole_form_complete':False,'overflow':False,'fields':[{'ref':'e11','status':'unprocessed'}],'omitted_fields':3,'confirmed_ref_mask':'0','snapshot_sha256':hashlib.sha256(json.dumps(rows,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()}
    return {'schema_version':'web-action.model-observation.v3','goal':'Use originals','history':[json.dumps(progress),json.dumps({'event':'validation_feedback','result':'independent_file_pending','ref':'e11','write_dispatched':False})],
            'elements':[element],'materials':[{'material_ref':'r1','kind':'file','label':'증명사진','purpose':'PHOTO','media_type':'image/png'},{'material_ref':'r2','kind':'file','label':'성적증명서','purpose':'TRANSCRIPT','media_type':'application/pdf'}],
            'execution_state':{'save_status':'not_requested','readback_status':'not_checked'}}

def test_current_independent_file_review_keeps_model_choice_and_original_scope(monkeypatch):
    monkeypatch.setenv('WEB_ACTION_MODEL_FORMAT','v3');value=observation();before=copy.deepcopy(value)
    messages=messages_for_model('same-model',value);payload=json.loads(messages[1]['content'])
    assert payload['phase']=='independent_file_review' and len(payload['materials'])==1 and value==before
    for action,ref in [('upload','e11'),('needs_user_input',None)]:assert validate_action({'action':action,'element_ref':ref},value)['action']==action


@pytest.mark.parametrize('accepted', [[], ['application/pdf']])
def test_file_review_keeps_multiple_purposes_without_guessing_undeclared_formats(accepted):
    value=observation()
    value['elements'][0]['accept']=accepted
    value['materials'].append({'material_ref':'r3','kind':'file','label':'졸업증명서','purpose':'GRADUATION','media_type':'application/pdf'})
    before=copy.deepcopy(value)
    payload=json.loads(independent_file_review_messages(value)[1]['content'])
    assert payload['format_constraints']==('declared' if accepted else 'not_declared')
    assert {m['material_ref'] for m in payload['materials']}==({'r2','r3'} if accepted else {'r1'})
    assert value==before
    assert 'A separate resolver chooses the exact approved file' in independent_file_review_messages(value)[0]['content']

@pytest.mark.parametrize('change',['stale','filled','disabled','duplicate','mime','missing_feedback','claimed_write','wrong_ref','saved','multiple_fields'])
def test_uncertain_file_scope_does_not_change_phase(change):
    value=observation()
    if change=='stale':value['elements'][0]['name']='다른 파일'
    elif change=='filled':value['elements'][0]['valuePresent']=True
    elif change=='disabled':value['elements'][0]['disabled']=True
    elif change=='duplicate':value['materials'].append(copy.deepcopy(value['materials'][0]))
    elif change=='mime':value['materials'][0]['media_type']=None
    elif change=='missing_feedback':value['history'].pop()
    elif change in {'claimed_write','wrong_ref'}:
        feedback=json.loads(value['history'][-1]);feedback['write_dispatched' if change=='claimed_write' else 'ref']=True if change=='claimed_write' else 'e0';value['history'][-1]=json.dumps(feedback)
    elif change=='saved':value['execution_state']['save_status']='acknowledged'
    else:value['elements'].append({**value['elements'][0],'ref':'e12'})
    assert independent_file_review_messages(value) is None


def test_file_caption_shortlist_keeps_every_same_purpose_competitor_and_originals():
    materials=[{'material_ref':'r1','label':'자료 A 성적증명서','purpose':'TRANSCRIPT'},
               {'material_ref':'r2','label':'다른 학교 성적증명서','purpose':'TRANSCRIPT'},
               {'material_ref':'r3','label':'졸업증명서','purpose':'GRADUATION'},
               {'material_ref':'r4','label':'어학 성적표','purpose':'LANGUAGE_TEST'}]
    before=copy.deepcopy(materials)
    assert file_review_candidates({'name':'성적증명서 파일 첨부'},materials)==materials[:2]
    for name in ['증명서 첨부','증빙 파일','첨부파일','지원서','어학·학교 증명서','CV']:
        assert file_review_candidates({'name':name},materials)==materials
    assert materials==before


def test_caption_match_never_hides_conflicting_purpose_or_changes_same_purpose_scope():
    materials=[{'material_ref':'r1','label':'성적증명서','purpose':'TRANSCRIPT'},
               {'material_ref':'r2','label':'성적증명서','purpose':'OTHER'}]
    assert file_review_candidates({'name':'성적증명서 첨부'},materials)==materials
    english=[{'material_ref':'r1','label':'Approved Resume','purpose':'RESUME'},
             {'material_ref':'r2','label':'CV English','purpose':'RESUME'},
             {'material_ref':'r3','label':'Portfolio','purpose':'PORTFOLIO'}]
    assert file_review_candidates({'name':'Upload Resume'},english)==english[:2]
