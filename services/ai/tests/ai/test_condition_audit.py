"""명시된 항목 누락·범주 혼합·저장 입구 회귀. 원문을 대신 채우지 않는다."""

import copy
import importlib
import json
from pathlib import Path

import pytest
from test_posting_table import fact
from test_posting_work_conditions import raw_input

from collector import analysis, db
from collector.condition_audit import (
    audit,
    explicit_source_facts,
    is_employer_allowance,
    is_explicit_preference,
    source_anchors,
)


@pytest.mark.parametrize("contact", ["support@road.com 010-0000-0000", "https://example.com/road/123"])
def test_address_scope_does_not_treat_contact_or_url_as_a_street(contact):
    assert list(explicit_source_facts("근무지\n" + contact)) == []


@pytest.fixture
def extractor(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).parents[2] / "notebooks/posting_extract"))
    return importlib.import_module("extract_v4")


def test_retirement_in_insurance_is_rejected_even_with_real_quote(extractor):
    raw, item = raw_input()
    raw["jobs"][0]["insurance"].append(copy.deepcopy(raw["jobs"][0]["severance"]))
    with pytest.raises(ValueError, match="classification.retirement"):
        extractor.postprocess(json.dumps(raw), item)


@pytest.mark.parametrize("field", ["insurance", "severance"])
def test_present_source_cannot_be_marked_absent(extractor, field):
    raw, item = raw_input()
    raw["jobs"][0][field] = [fact(state="not_stated")] if field == "insurance" else fact(state="not_stated")
    with pytest.raises(ValueError, match="missing:" + field):
        extractor.postprocess(json.dumps(raw), item)


def test_annual_leave_outside_benefit_heading_is_not_silently_omitted(extractor):
    raw, item = raw_input()
    item["text"] += "\n[근무조건]\n- 연차휴가 제공\n- 주말 근무시 특근 수당 지급"
    with pytest.raises(ValueError, match="missing:benefits"):
        extractor.postprocess(json.dumps(raw), item)


def test_negated_value_must_keep_qualifier(extractor):
    raw, item = raw_input()
    raw["jobs"][0]["benefits"][0]["value"] = "기숙사"
    with pytest.raises(ValueError, match="qualifier_lost"):
        extractor.postprocess(json.dumps(raw), item)


def test_financial_product_duties_are_not_employee_insurance_or_pension():
    text = "담당업무\n- 퇴직연금 상품 판매\n- 건강보험 심사\n자격요건\n- 퇴직연금 운용 경력\n복리후생\n- 중식 제공"
    assert list(source_anchors(text)) == [("benefits", "중식", 7)]


def test_empty_heading_is_not_a_retirement_promise():
    assert list(source_anchors("[퇴직금]\n[근무조건]")) == []


def test_multiple_roles_are_not_forced_to_share_conditions(extractor):
    raw, item = raw_input()
    other = copy.deepcopy(raw["jobs"][0])
    other["severance"] = fact(state="not_stated")
    raw["jobs"].append(other)
    label, _ = extractor.postprocess(json.dumps(raw), item)
    assert label["jobs"][1]["severance"]["state"] == "not_stated"


@pytest.mark.parametrize("mutation", ["missing", "forged_evidence", "missing_text", "control_location"])
def test_import_gate_does_not_trust_producer_ok(tmp_path, monkeypatch, extractor, mutation):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    if mutation == "missing":
        label["jobs"][0]["severance"] = fact(state="not_stated")
    elif mutation == "forged_evidence":
        label["jobs"][0]["salary"]["value"] = "연봉 9억원"
    elif mutation == "control_location":
        label["jobs"][0]["location"] = fact("서울\u0001인천", state="known", refs=["e1"])
    else:
        del item["text"]
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "test", "one", "합성 공고", "합성 기업", "https://example.com/1")
    con.commit()
    labels, manifest = tmp_path / "labels.jsonl", tmp_path / "manifest.jsonl"
    record = {"id": 1, "status": "ok", "prompt_version": extractor.PROMPT_VERSION,
              "postprocess_version": extractor.POSTPROCESS_VERSION, "label": label}
    original = copy.deepcopy(record)
    labels.write_text(json.dumps(record), encoding="utf-8")
    manifest.write_text(json.dumps({**item, "id": 1}), encoding="utf-8")
    assert analysis.import_file(con, labels, manifest, "synthetic")["failed"] == 1
    stored = analysis.read(con, [1])[1]
    assert stored["status"] == "failed" and stored["label"] is None
    assert stored["postprocessVersion"] == extractor.POSTPROCESS_VERSION
    assert json.loads(labels.read_text(encoding="utf-8")) == original
    con.close()


def test_name_heading_and_missing_date_precision_are_reported(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    label["jobs"][0]["name"]["value"] = "근거 없는 직무"
    label["start"]["precision"] = "until_filled"
    errors = audit(label, item["text"])
    assert "unsupported:jobs[0].name" in errors and "date_precision:start" in errors


def test_footer_preference_cannot_be_lost_under_other_heading(extractor):
    raw, item = raw_input()
    item["text"] += "\n유의사항\n국가유공자 및 보훈 대상자 가점 적용"
    with pytest.raises(ValueError, match="missing:preferred"):
        extractor.postprocess(json.dumps(raw), item)


def test_insurance_is_not_duplicated_as_generic_benefit(extractor):
    raw, item = raw_input()
    raw["jobs"][0]["benefits"].extend(copy.deepcopy(raw["jobs"][0]["insurance"]))
    with pytest.raises(ValueError, match="classification.insurance"):
        extractor.postprocess(json.dumps(raw), item)


def test_control_characters_are_rejected_after_generation(extractor):
    raw, item = raw_input()
    raw["jobs"][0]["location"]["value"] = "서울\u0001인천"
    with pytest.raises(ValueError, match="제어문자"):
        extractor.postprocess(json.dumps(raw), item)


def test_hours_in_benefit_section_and_explicit_duties_are_not_lost(extractor):
    raw, item = raw_input()
    item["text"] += "\n주요 업무\n신제품 개발 기획\n시장 조사 및 분석\n자격요건\n복지 및 혜택\n주5일제\n수평적 문화 제공"
    label, _ = extractor.postprocess(json.dumps(raw), {**item, "text": item["text"].split("\n주요 업무")[0]})
    errors = audit(label, item["text"])
    assert any(e.startswith("missing:work_hours") for e in errors)
    assert len([e for e in errors if e.startswith("missing:duties")]) == 2
    assert any(e.startswith("missing:benefits") for e in errors)


def test_duty_section_ends_before_requirements_and_skips_group_headings():
    text = "주요 업무\n품질 및 형상 관리:\n소스코드 및 DB 형상 관리\n자격요건\n프로젝트 관리 경험\n복리후생"
    assert list(source_anchors(text)) == [("duties", "소스코드 및 DB 형상 관리", 3)]


def test_company_introduction_under_duties_heading_is_not_forced_into_duties():
    text = "📋 주요업무\n우리는 기술 혁신과 연구 개발을 통해 솔루션을 제공합니다.\n[모집분야]"
    assert list(source_anchors(text)) == []


def test_numbered_branch_locations_survive_address_shortening(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    errors = audit(label, item["text"] + "\n2) 인도법인(첸나이)\n3) 멕시코법인(몬테레이)")
    assert len([e for e in errors if e.startswith("missing:location")]) == 2


def test_career_level_must_not_contradict_own_entry_requirements(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    label["jobs"][0]["career_level"] = fact("경력", state="known", refs=["e1"])
    label["jobs"][0]["requirements"] = [fact("경력 무관 (신입 지원 가능)", state="known", refs=["e1"])]
    assert "classification.career:jobs[0].career_level" in audit(label, item["text"])


@pytest.mark.parametrize("value", ["주5일제", "주 4일 근무, 연차 및 반차 제공"])
def test_weekly_schedule_cannot_remain_in_benefits_even_when_mixed_with_leave(extractor, value):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    label["jobs"][0]["benefits"].append(fact(value, state="known", refs=["e1"]))
    before = copy.deepcopy(label)
    errors = audit(label, item["text"] + "\n복리후생\n" + value)
    assert any(error.startswith("classification.work_hours:") for error in errors)
    assert label == before


@pytest.mark.parametrize("value", ["주말 근무시 특근 수당 지급", "야근수당 별도 지급", "명절 상여금"])
def test_employer_payment_is_not_a_candidate_preference(extractor, value):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    label["jobs"][0]["preferred"].append(fact(value, state="known", refs=["e1"]))
    assert is_employer_allowance(value)
    assert any(error.startswith("classification.benefits:") for error in audit(label, item["text"]))


@pytest.mark.parametrize("value", [
    "특근 수당 지급 업무 경험자 우대", "야근수당 지급 관련 지식 보유", "급여·명절 상여금 업무 경력",
    "야근수당 지급 가능자 우대", "수당 지급 정책에 대한 업무 이해도",
])
def test_payroll_qualification_is_not_misclassified_as_employer_allowance(value):
    assert not is_employer_allowance(value)


def test_mandatory_source_facts_are_heading_scoped_and_exclude_optional_subclauses():
    text = (
        "회사 소개\n경력 9년 이상\n자격요건\n학력/경력:\n전문학사 이상 (관련 전공 우대)\n"
        "기술 스택 (필수):\nLanguage: Kotlin\nDatabase: PostgreSQL 또는 MySQL (SQL 튜닝 역량 보유자 우대)\n"
        "원활한 협업 능력\n우대사항\n공공사업 수행 경험 우대\n복리후생\n중식 제공"
    )
    assert list(explicit_source_facts(text)) == [
        ("requirements", "전문학사 이상", 5),
        ("requirements", "Language: Kotlin", 7),
        ("requirements", "Database: PostgreSQL 또는 MySQL", 8),
        ("requirements", "원활한 협업 능력", 9),
    ]


def test_missing_mandatory_skills_are_detected_without_inventing_values(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    text = item["text"] + "\n자격요건\n기술 스택 (필수):\nLanguage: Kotlin\nFramework: Ktor\n우대사항"
    original = copy.deepcopy(label)
    missing = [error for error in audit(label, text) if error.startswith("missing:requirements:")]
    assert len(missing) == 2 and label == original
    label["jobs"][0]["requirements"] = [fact("Language: Kotlin", state="known", refs=["e1"]),
                                        fact("Framework: Ktor", state="known", refs=["e1"])]
    assert not any(error.startswith("missing:requirements:") for error in audit(label, text))


def test_inline_bulleted_requirements_preserve_clauses_and_do_not_force_group_labels():
    text = "자격요건\n(스킬)* Kotlin, 서버 API 개발\n(자격요건)* 학력: 전문학사 이상* 경력: 3년 이상\n우대사항"
    assert list(explicit_source_facts(text)) == [
        ("requirements", "Kotlin, 서버 API 개발", 2),
        ("requirements", "학력: 전문학사 이상", 3),
        ("requirements", "경력: 3년 이상", 3),
    ]


def test_full_worksite_address_is_required_beyond_a_city_or_branch_name(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    text = item["text"] + "\n근무지역\n1) 국내법인\n경기 성남시 판교로 123, 4층\n2) 해외법인\n44 Example Road, Unit 2\n전형절차"
    label["jobs"][0]["location"] = fact("경기 성남시, 해외법인", state="known", refs=["e1"])
    errors = [error for error in audit(label, text) if error.startswith("missing:location:")]
    assert len(errors) == 2
    label["jobs"][0]["location"]["value"] = "경기 성남시 판교로 123, 4층 / 44 Example Road, Unit 2"
    assert not any(error.startswith("missing:location:") for error in audit(label, text))


def test_location_section_stops_at_other_conditions_and_skips_map_scale_and_recommendations():
    text = (
        "회사 소개\n본사 서울 테스트로 100\n근무지\n경기 테스트로 22\n100m\n"
        "근무시간 09:00~18:00 UTC\n면접은 13:00 ZOOM\n추천 공고\n근무지 서울 다른길 33"
    )
    assert list(explicit_source_facts(text)) == [("location", "경기 테스트로 22", 4)]


@pytest.mark.parametrize("state,value", [("known", "경력"), ("known", "신입·경력"), ("unknown", None)])
def test_explicit_career_unrestricted_requires_exact_category_even_if_requirement_was_omitted(extractor, state, value):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    label["jobs"][0]["career_level"] = fact(value, state=state, refs=["e1"] if state == "known" else [])
    text = item["text"] + "\n자격요건\n경력 무관 (신입 지원 가능)\n우대사항"
    assert "classification.career:jobs[0].career_level" in audit(label, text)
    label["jobs"][0]["career_level"] = fact("무관", state="known", refs=["e1"])
    assert "classification.career:jobs[0].career_level" not in audit(label, text)


def test_entry_level_allowed_alone_does_not_force_unrestricted_category(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    label["jobs"][0]["career_level"] = fact("신입·경력", state="known", refs=["e1"])
    text = item["text"] + "\n자격요건\n신입 지원 가능\n우대사항"
    assert "classification.career:jobs[0].career_level" not in audit(label, text)


def test_summary_metadata_does_not_override_body_requirements(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    label["jobs"][0]["career_level"] = fact("경력", state="known", refs=["e1"])
    text = "경력 무관\n회사 소개\n" + item["text"]
    assert not any(error.startswith(("missing:requirements:", "classification.career:")) for error in audit(label, text))


def test_strengthened_source_coverage_never_assigns_requirements_or_locations_across_jobs(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    label["jobs"].append(copy.deepcopy(label["jobs"][0]))
    text = item["text"] + "\n자격요건\n경력 무관\nKotlin 개발 경험\n근무지 서울 테스트로 99\n전형절차"
    original = copy.deepcopy(label)
    errors = audit(label, text)
    assert not any(error.startswith(("missing:requirements:", "missing:location:", "classification.career:"))
                   for error in errors)
    assert label == original


def test_contact_details_after_application_boundary_are_not_worksite_addresses():
    text = (
        "근무지\n서울 합성로 123\n지원하기\n접수 마감 2026-12-31\n"
        "문의 이메일 hr@example.com 010-0000-0000\n문의처: 서울 다른로 77"
    )
    assert list(explicit_source_facts(text)) == [("location", "서울 합성로 123", 2)]


@pytest.mark.parametrize("line", ["문의 이메일 hr@example.com 010-0000-0000", "채용 코드 JOB2026", "지도 축척 100m"])
def test_latin_letters_and_numbers_alone_do_not_form_an_address(line):
    assert list(explicit_source_facts("근무지\n" + line)) == []


@pytest.mark.parametrize("nearby_requirement", ["근무지 인근 거주 가능자", "근무지: 인근 거주 가능자"])
def test_worksite_word_inside_requirement_never_switches_to_location_section(nearby_requirement):
    text = "자격요건\n" + nearby_requirement + "\n운전면허 필수\n우대사항"
    assert list(explicit_source_facts(text)) == [
        ("requirements", nearby_requirement, 2), ("requirements", "운전면허 필수", 3),
    ]


def test_inline_optional_clause_keeps_explicit_mandatory_sibling_only():
    assert list(explicit_source_facts("자격요건\nJava 필수, Kotlin 우대\n우대사항")) == [
        ("requirements", "Java 필수", 2),
    ]
    assert list(explicit_source_facts("자격요건\nJava, Kotlin 우대\n우대사항")) == []


def test_long_requirement_can_be_preserved_by_different_exact_source_partitions(extractor):
    clause = " ".join(f"기술{number:03d} 활용능력" for number in range(30))
    assert len(clause) == 329
    text = "자격요건\n" + clause + "\n우대사항"
    hints = list(explicit_source_facts(text))
    assert len(hints) > 1 and all(field == "requirements" and line == 2 and len(value) <= 280
                                 and value in clause for field, value, line in hints)
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    words = clause.split()
    # 모델이 helper의 절단 위치와 다르게 나눠도 원문 전체를 빠짐없이 보존하면 통과한다.
    selected = [" ".join(words[start:start + 13]) for start in range(0, len(words), 13)]
    assert not any(value == hint[1] for value in selected for hint in hints)
    label["jobs"][0]["requirements"] = [fact(value, state="known", refs=["e1"]) for value in selected]
    assert not any(error.startswith("missing:requirements:") for error in audit(label, text))
    label["jobs"][0]["requirements"].pop(2)
    assert any(error.startswith("missing:requirements:") for error in audit(label, text))


def test_requirement_span_coverage_does_not_accept_generated_or_unrelated_completions(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    text = "자격요건\nJava 필수 및 Kotlin 경험\n우대사항"
    label["jobs"][0]["requirements"] = [fact("Java 필수", state="known", refs=["e1"]),
                                        fact("Kotlin 경험 권장", state="known", refs=["e1"])]
    assert any(error.startswith("missing:requirements:") for error in audit(label, text))


@pytest.mark.parametrize("value", [
    "공공기관 SI 또는 O&M(운영·유지보수) 사업 수행 경험 우대",
    "관련 직무 경험자 우대", "Kotlin 프로젝트 경험 우대.", "국가보훈 대상자 우대!",
])
def test_explicit_single_preference_is_recognized_without_changing_its_words(value):
    assert is_explicit_preference(value)


@pytest.mark.parametrize("value", [
    "전문학사 이상 (컴퓨터공학 및 관련 전공 우대)",
    "Java 필수, Kotlin 우대", "Java 필수 및 Kotlin 우대", "경력 3년 이상인 지원자 우대",
    "자격요건 충족자 우대", "기술 경험 required 및 전공 우대", "지원자격 충족 및 전공 우대",
    "Java 경험; Kotlin 우대", "Java 가능\nKotlin 우대", "Java 경험 (Kotlin 우대)",
    "우대사항", "우대", "관련 직무 경험 보유",
])
def test_mixed_or_ambiguous_preference_does_not_remove_mandatory_conditions(value):
    assert not is_explicit_preference(value)


@pytest.mark.parametrize("also_in_preferred", [False, True])
def test_pure_preference_cannot_be_kept_as_mandatory_requirement(extractor, also_in_preferred):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    value = "공공기관 시스템 운영 사업 수행 경험 우대"
    label["jobs"][0]["requirements"] = [fact(value, state="known", refs=["e1"])]
    if also_in_preferred:
        label["jobs"][0]["preferred"].append(fact(value, state="known", refs=["e1"]))
    before = copy.deepcopy(label)
    errors = audit(label, item["text"] + "\n우대사항\n" + value)
    assert "classification.preferred:jobs[0].requirements[0]" in errors
    assert label == before


def test_preference_classification_is_local_to_the_affected_role(extractor):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    label["jobs"].append(copy.deepcopy(label["jobs"][0]))
    label["jobs"][1]["requirements"] = [fact("해당 직무 경험자 우대", state="known", refs=["e1"])]
    errors = audit(label, item["text"])
    assert [error for error in errors if error.startswith("classification.preferred:")] == [
        "classification.preferred:jobs[1].requirements[0]",
    ]
