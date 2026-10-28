import json
import sys

import pytest

from modeling.question_navigation.contract import validate_action, validate_extraction, validate_target
from modeling.question_navigation.score import main as score_main
from modeling.question_navigation.score import score_all, score_case, summarize


def question(text="지원 동기는 무엇입니까?"):
    return {
        "text": text,
        "max_length": 1000,
        "length_unit": "character",
        "required": True,
        "evidence": text + " 1000자 필수",
    }


def test_missing_and_hallucinated_questions_are_separate():
    ref = {"review_status": "source_checked", "questions": [question(), question("협업 경험은?")]}
    got = {"status": "observed", "questions": [question(), question("장점은?")]}
    s = score_case(ref, got)
    assert (s["matched"], s["missing"], s["extra"], s["exact_case"]) == (1, 1, 1, False)
    assert summarize([{"score": s, "latency_seconds": 2}])["recall"] == 0.5


def test_duplicate_is_extra_and_metadata_must_match():
    ref = {"review_status": "source_checked", "questions": [question()]}
    s = score_case(ref, {"status": "observed", "questions": [{**question(), "length_unit": "byte"}, question()]})
    assert s["extra"] == 1 and s["metadata_correct"] == 0 and not s["exact_case"]


def test_auth_gate_is_not_zero_question_gold():
    s = score_case({"review_status": "unobserved", "questions": None}, {"status": "observed", "questions": []})
    assert not s["scorable"]
    assert summarize([{"score": s}])["recall"] is None


def test_missing_prediction_stays_in_denominator():
    refs = [{"id": str(i), "review_status": "source_checked", "questions": [question()]} for i in range(2)]
    report = score_all(refs, [{"id": "0", "status": "observed", "questions": [question()]}])
    assert report["summary"]["recall"] == 0.5
    assert report["summary"]["scorable_cases"] == 2
    assert report["rows"][1]["prediction_present"] is False
    assert not score_case(refs[0], {"status": "failed", "questions": [question()]})["matched"]
    with pytest.raises(ValueError, match="DUPLICATE_CASE_ID"):
        score_all(refs, [{"id": "0"}, {"id": "0"}])
    with pytest.raises(ValueError, match="UNKNOWN_CASE_ID"):
        score_all(refs, [{"id": "unknown"}])


def test_navigation_rejects_write_and_unobserved_elements():
    observation = {"elements": [{"id": 1, "tag": "button", "type": "button", "label": "임시 저장"}]}
    with pytest.raises(ValueError, match="WRITE_ACTION_BLOCKED"):
        validate_action({"action": "click", "element_id": 1, "reason": "읽기"}, observation)
    with pytest.raises(ValueError, match="ELEMENT_NOT_ACTIONABLE"):
        validate_action({"action": "click", "element_id": 2, "reason": "읽기"}, observation)
    with pytest.raises(ValueError, match="ACTION_NOT_ALLOWED"):
        validate_action({"action": "evaluate", "element_id": None, "reason": "코드"}, observation)


def test_same_id_with_different_source_cannot_be_scored():
    ref = {"id": "fixed", "source_sha256": "source-a", "review_status": "source_checked", "questions": [question()]}
    for source in [None, "source-b"]:
        prediction = {"id": "fixed", "source_sha256": source, "status": "observed", "questions": [question()]}
        with pytest.raises(ValueError, match="PREDICTION_SOURCE_MISMATCH"):
            score_all([ref], [prediction])
    assert score_all([ref], [])["summary"]["missing"] == 1


def test_custom_pointer_candidate_still_rejects_write_and_plain_text():
    element = {"id": 0, "tag": "div", "cursor": "pointer", "label": "공고 보기"}
    action = {"action": "click", "element_id": 0, "reason": "공고 조회"}
    assert validate_action(action, {"elements": [element]}) == action
    with pytest.raises(ValueError, match="WRITE_ACTION_BLOCKED"):
        validate_action(action, {"elements": [{**element, "label": "지원서 저장"}]})
    with pytest.raises(ValueError, match="ELEMENT_NOT_ACTIONABLE"):
        validate_action(action, {"elements": [{**element, "cursor": "auto"}]})


def test_question_evidence_and_url_boundaries():
    value = {"status": "observed", "questions": [question()]}
    validate_extraction(value, {"text": question()["evidence"]})
    with pytest.raises(ValueError, match="QUESTION_NOT_GROUNDED"):
        validate_extraction(value, {"text": "질문을 불러오려면 로그인하세요"})
    for url in ["http://talent.hyundai.com/", "https://talent.hyundai.com.evil.test/", "https://x@talent.hyundai.com/"]:
        with pytest.raises(ValueError):
            validate_target(url, {"talent.hyundai.com"})


def test_score_cli_preserves_unicode_line_separator_and_previous_results(tmp_path, monkeypatch):
    q = question("경험\u2028설명")
    ref = {"id": "unicode", "review_status": "source_checked", "questions": [q]}
    prediction = {"id": "unicode", "status": "observed", "questions": [q]}
    refs, preds, out = (tmp_path / name for name in ("refs.jsonl", "preds.jsonl", "score.json"))
    refs.write_text(json.dumps(ref, ensure_ascii=False) + "\n", encoding="utf-8")
    preds.write_text(json.dumps(prediction, ensure_ascii=False) + "\n", encoding="utf-8")
    monkeypatch.setattr(
        sys, "argv", ["score", "--reference", str(refs), "--predictions", str(preds), "--out", str(out)]
    )
    score_main()
    assert json.loads(out.read_text(encoding="utf-8"))["summary"]["exact_cases"] == 1
    original = out.read_bytes()
    with pytest.raises(FileExistsError):
        score_main()
    assert out.read_bytes() == original
