"""공개 원문을 복사하지 않은 합성 사례로 채용·조건·목록 경계를 검사한다."""

import pytest

from app.ai.v3_payload import validate_label
from collector.condition_audit import AUDITED_POSTPROCESS, VERSION, audit, explicit_source_facts, source_anchors


def sample(text, **values):
    def unknown():
        return {"value": None, "state": "unknown", "evidence_ids": []}
    job = {key: unknown() for key in ("name", "career_level", "employment_type", "location", "headcount",
                                     "salary", "work_hours", "severance")}
    job.update({key: [] for key in ("requirements", "preferred", "insurance", "benefits", "duties")})
    label = {"schema_version": "posting-extract.v4", "title": unknown(), "company_name": unknown(),
             "company_type": unknown(), "application_url": unknown(), "jobs": [job],
             "start": {"raw": unknown(), "precision": "unknown"}, "end": {"raw": unknown(), "precision": "unknown"},
             "questions": {"status": "complete", "items": []}, "evidence": [], "issues": []}
    for field, items in values.items():
        for value in items if isinstance(items, list) else [items]:
            ref = "e" + str(len(label["evidence"]) + 1)
            start = text.find(value)
            label["evidence"].append({"id": ref, "kind": "text", "document_id": "body", "start": max(0, start),
                                      "end": max(0, start) + len(value), "quote": value, "verified": True})
            fact = {"value": value, "state": "known", "evidence_ids": [ref]}
            if isinstance(job[field], list):
                job[field].append(fact)
            else:
                job[field] = fact
    validate_label(label)
    return label


def test_audit_version_keeps_existing_contracts_and_adds_new_postprocess():
    assert VERSION == "conditions-v6"
    assert {"v4.1", "v4.2", "v4.3", "v4.4", "v4.5"} <= set(AUDITED_POSTPROCESS)


@pytest.mark.parametrize("text", [
    "채용 전형\n서류 심사\n건강검진 및 신원조회 (적/부)",
    "전형 방법\n건강검진\n최종 선발",
    "지원자는 건강검진 후 신원조회를 받습니다",
])
def test_recruitment_screening_is_not_required_as_employee_benefit(text):
    assert not [anchor for anchor in source_anchors(text) if anchor[0] == "benefits"]
    assert audit(sample(text), text) == []


@pytest.mark.parametrize("value", ["건강검진", "건강검진 및 신원조회 (적/부)"])
def test_coerced_screening_benefit_is_rejected_even_with_real_quote(value):
    text = "채용 전형\n건강검진 및 신원조회 (적/부)"
    label = sample(text, benefits=[value])
    assert "classification.recruitment_health_check:jobs[0].benefits[0]" in audit(label, text)


def test_recruitment_health_check_is_rejected_with_multiline_supporting_quote():
    text = "채용 전형\n건강검진 및 신원조회\n최종 선발"
    label = sample(text, benefits=["건강검진"])
    label["evidence"][0].update({"quote": text, "start": 0, "end": len(text)})
    assert "classification.recruitment_health_check:jobs[0].benefits[0]" in audit(label, text)


@pytest.mark.parametrize("value", [
    "정기 건강검진 비용 제공", "건강검진 유급휴가 2일 지원", "연 2회 건강검진 제공",
])
def test_actual_employee_health_benefit_is_still_required(value):
    text = "복리후생\n" + value
    assert "missing:benefits:line2" in audit(sample(text), text)
    assert audit(sample(text, benefits=[value]), text) == []
    errors = audit(sample(text, insurance=[value]), text)
    assert "classification.benefits:jobs[0].insurance[0]" in errors
    assert "missing:benefits:line2" in errors


def test_recruitment_heading_does_not_erase_explicit_employee_health_support():
    value = "직원에게 정기 건강검진 비용 제공"
    text = "전형 절차\n" + value
    assert "missing:benefits:line2" in audit(sample(text), text)
    assert audit(sample(text, benefits=[value]), text) == []


def test_repeated_health_quote_is_not_forced_into_recruitment_context():
    text = "채용 전형\n건강검진\n복리후생\n정기 건강검진 제공"
    errors = audit(sample(text, benefits=["건강검진"]), text)
    assert not any(error.startswith("classification.recruitment_health_check:") for error in errors)


@pytest.mark.parametrize("intro", [
    "[이러한 분들을 찾습니다]", "‘이런 분을 찾고 있습니다’", "이러한 분이라면 성과에 믿음이 생길 것 같습니다",
])
def test_requirement_editorial_intro_does_not_become_a_qualification(intro):
    text = "자격요건\n" + intro + "\nRust 기반 서버 구현 경험\n우대사항\n임베디드 개발 경험 우대"
    assert list(explicit_source_facts(text)) == [("requirements", "Rust 기반 서버 구현 경험", 3)]
    label = sample(text, requirements=["Rust 기반 서버 구현 경험"])
    assert audit(label, text) == []


@pytest.mark.parametrize("substantive", [
    "이러한 분들을 찾습니다: 통계 전공 필수",
    "이런 분이라면 목표 구현에 개발 경험이 필요할 것 같아요",
    "이런 분이라면 목표 달성에 경력 4년 이상이 필요할 것 같습니다",
])
def test_requirement_intro_wording_with_actual_condition_is_preserved(substantive):
    text = "자격요건\n" + substantive
    assert list(explicit_source_facts(text)) == [("requirements", substantive, 2)]
    assert "missing:requirements:line2" in audit(sample(text), text)


def test_arrow_list_marker_is_not_required_as_duty_content():
    value = "설비 로그 데이터 분석"
    text = "주요 업무\n＞ " + value
    assert list(source_anchors(text)) == [("duties", value, 2)]
    assert audit(sample(text, duties=[value]), text) == []


def test_arrow_before_numeric_requirement_is_a_preserved_comparison():
    text = "자격요건\n＞ 4년 실무 경험"
    assert list(explicit_source_facts(text)) == [("requirements", "＞ 4년 실무 경험", 2)]
    assert "missing:requirements:line2" in audit(sample(text, requirements=["4년 실무 경험"]), text)


def test_data_mining_detail_is_required_only_in_explicit_duty_section():
    duty = "통계 기법 기반 데이터 마이닝 및 변수 추출"
    text = ("회사 소개\n＞ 데이터 마이닝 기술 개발\n주요 업무\n데이터 마이닝 및 Feature 추출\n＞ " + duty
            + "\n우대사항\n＞ 변수 추출 경험 우대\n회사 소개\n＞ 데이터 마이닝 기술 개발")
    assert list(source_anchors(text)) == [("duties", duty, 5)]
    assert "missing:duties:line5" in audit(sample(text), text)
    assert audit(sample(text, duties=[duty]), text) == []


def test_existing_supported_duties_do_not_hide_a_missing_data_mining_detail():
    kept = "설비 로그 분석 및 리포트 작성"
    missing = "공정 데이터 마이닝 및 핵심 변수 추출"
    text = "담당업무\n＞ " + kept + "\n＞ " + missing + "\n자격요건"
    errors = audit(sample(text, duties=[kept]), text)
    assert "missing:duties:line2" not in errors and "missing:duties:line3" in errors


def test_insurance_retirement_and_work_schedule_mixing_remains_blocked():
    mixed = "4대보험과 퇴직연금 제공"
    schedule = "주 4일 근무"
    text = "근무조건\n" + mixed + "\n" + schedule
    errors = audit(sample(text, insurance=[mixed], severance=mixed, benefits=[schedule]), text)
    assert "classification.retirement:jobs[0].insurance[0]" in errors
    assert "classification.insurance:jobs[0].severance[0]" in errors
    assert "classification.work_hours:jobs[0].benefits[0]" in errors
    assert "missing:work_hours:line3" in errors


def test_rewritten_colon_in_duty_quote_is_not_accepted_as_grounded_source():
    text = "담당업무\n1. 공정 품질 검증\n측정 데이터를 검토하고 결함을 분석"
    invented = "공정 품질 검증: 측정 데이터를 검토하고 결함을 분석"
    errors = audit(sample(text, duties=[invented]), text)
    assert "unsupported:jobs[0].duties[0]" in errors
