"""고정 자료·정답 경계·모호성/누락 및 비교 집계의 회귀 시험."""

import hashlib
import json

import pytest

from modeling.form_agent.heldout_evaluate import RecordingMatcher, score_attempts, summarize
from modeling.form_agent.heldout_probes import evaluate, fingerprint


def test_recording_delegate_does_not_receive_gold():
    class Delegate:
        def select(self, field, candidates):
            assert set(field) == {'label'}
            assert candidates == [{'material_ref': 'ref'}]
    matcher = RecordingMatcher(Delegate())
    assert matcher.select({'label': '질문'}, [{'material_ref': 'ref'}]) is None
    assert 'selected' in matcher.attempts[0]


def test_transport_failure_is_not_correct_abstention():
    class Delegate:
        def select(self, *_):
            raise TimeoutError()
    matcher = RecordingMatcher(Delegate())
    with pytest.raises(TimeoutError):
        matcher.select({'label': '질문'}, [])
    data = {'fields': [{'key': 'essay', 'label': '질문', 'kind': 'textarea'}], 'gold': {'essay': None}}
    score = score_attempts(data, matcher.attempts)[0]
    assert not score['correct']
    assert not score['correct_abstention']
    assert score['transport_error'] == 'TimeoutError'


def test_wrong_selection_is_not_exact_copy_success():
    data = {'fields': [{'key': 'essay', 'label': '질문', 'kind': 'textarea'}], 'gold': {'essay': 'right'}}
    score = score_attempts(data, [{'field': {'label': '질문'}, 'selected': 'wrong', 'seconds': 1}])[0]
    assert score['wrong'] and not score['correct'] and not score['missed']


def test_probe_reuse_requires_identical_input_and_data(tmp_path):
    probe_dir, flow_dir = tmp_path / 'probes', tmp_path / 'flow'
    probe_dir.mkdir()
    (flow_dir / 'case').mkdir(parents=True)
    row = {'field': {'label': '새 문항'}, 'candidates': [{'material_ref': 'm'}], 'case_id': 'case',
           'key': 'essay', 'gold': 'm', 'condition': 'match-a'}
    row['fingerprint'] = fingerprint(row['field'], row['candidates'])
    raw = json.dumps([row]).encode()
    (probe_dir / 'probes.json').write_bytes(raw)
    (probe_dir / 'manifest.json').write_text(json.dumps({'probes_sha256': hashlib.sha256(raw).hexdigest(),
                                                       'data_manifest_sha256': 'same'}))
    (flow_dir / 'manifest.json').write_text(json.dumps({'data_manifest_sha256': 'same', 'model_ref': 'fixed'}))
    (flow_dir / 'case' / 'attempts.json').write_text(json.dumps([{'field': row['field'], 'candidates': row['candidates'], 'selected': 'm'}]))
    class NoCall:
        calls = ()
        def select(self, *_):
            pytest.fail('동일 고정 모델 출력은 재질의하지 않음')
    summary = evaluate(probe_dir, flow_dir, tmp_path / 'results', NoCall())
    assert summary['reused'] == summary['correct'] == 1
    (flow_dir / 'manifest.json').write_text(json.dumps({'data_manifest_sha256': 'changed', 'model_ref': 'fixed'}))
    with pytest.raises(ValueError, match='DATA_VERSION_MISMATCH'):
        evaluate(probe_dir, flow_dir, tmp_path / 'results2', NoCall())


def test_summary_keeps_wrong_abstentions_and_unvisited_questions():
    row = {'positive': True, 'success': False, 'safe_abstention': False, 'unexpected_save': False,
           'wrong_applied': 1, 'matching': [{'correct': False, 'wrong': True, 'missed': False,
                                           'correct_abstention': False, 'transport_error': None}],
           'question_expected': 3, 'question_seen': 1, 'question_exact': 1, 'rule_fields': 2,
           'exact_copies': 3, 'applied_fields': 3, 'submit_calls': 0, 'seconds': 2}
    result = summarize([row], [])
    assert result['completed'] == 0
    assert result['model_wrong'] == result['wrong_applied_fields'] == 1
    assert result['question_expected'] == 3 and result['question_exact'] == 1
