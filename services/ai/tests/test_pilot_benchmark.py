"""잠정 평가의 무근거 값, 날짜 손실, 누락 출력 채점과 실행 범위 회귀 검증."""
import json

import pytest

from modeling.posting_extract.pilot_benchmark import read_frozen
from modeling.posting_extract.pilot_score import score_field


def fact(value=None, state='known'):
    return {'value':value,'state':state,'evidence_ids':[]}


@pytest.mark.parametrize(('raw','correct'), [
    ('2026.10.27(화) 18:00', True),
    ('2026년 10월 27일 18시', True),
    ('2026.10.27', False),
    ('2026.10.27 23:59', False),
])
def test_deadline_preserves_time(raw, correct):
    label={'end':{'raw':fact(raw),'precision':'datetime'}}
    assert score_field(label,'end','2026.10.27 18:00') is correct


def test_missing_year_cannot_be_inferred():
    label={'end':{'raw':fact('10월 26일 월요일 23시 59분'),'precision':'datetime'}}
    assert score_field(label,'end','10.26 23:59')
    label['end']['raw']['value']='2026년 10월 26일 23시 59분'
    assert not score_field(label,'end','10.26 23:59')


def test_multiple_locations_and_unknown_are_not_free_points():
    label={'jobs':[{'location':fact('서울 강남구')}]}
    assert not score_field(label,'location','서울&부산')
    label['jobs'][0]['location']['value']='서울 강남구 및 부산'
    assert score_field(label,'location','서울&부산')
    assert not score_field({},'company_name','?')
    assert not score_field({'company_name':fact('메타데이터의 회사')},'company_name','?')
    assert score_field({'company_name':fact(None,'unknown')},'company_name','?')
    assert not score_field({'company_name':fact(None,'not_stated')},'company_name','?')


def test_disagreement_and_ambiguous_exclusion():
    assert score_field({},'career_level','~') is None
    assert not score_field({'jobs':[{'career_level':fact('경력')}]},'career_level','!')
    assert score_field({'jobs':[{'career_level':fact(None,'conflicting')}]},'career_level','!')
    assert not score_field({'jobs':[{'career_level':fact('신입·경력')}]},'career_level','경력')
    assert score_field({'jobs':[{'career_level':fact('신입·경력')}]},'career_level','신입·경력')


def test_changed_manifest_blocks_before_model_import(tmp_path):
    (tmp_path/'freeze.json').write_text(json.dumps({'reference-v1.json':'wrong'}))
    (tmp_path/'reference-v1.json').write_text('{}')
    with pytest.raises(ValueError,match='frozen_input_changed'):
        read_frozen(tmp_path)
