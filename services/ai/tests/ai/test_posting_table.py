"""추론 없이 기존 분석의 상태·근거·직무 범위를 보존하는 표 변환 검증."""

import copy
import json

import pytest

from app.ai.posting_table import project, project_structured
from app.ai.v3_payload import InvalidOutput


def fact(value=None, state="unknown", refs=None):
    return {"value": value, "state": state, "evidence_ids": refs or []}


def sample():
    text = "개발자 정규직 서울 신입 2명 Python 가능 학력무관 경력 3년 이상"
    evidence = {"id": "e1", "kind": "text", "document_id": "body", "start": 0,
                "end": len(text), "quote": text, "verified": True}
    role = {key: fact() for key in ("name", "career_level", "employment_type", "location", "headcount")}
    role.update(name=fact("개발자", "known", ["e1"]), career_level=fact("신입", "known", ["e1"]),
                employment_type=fact("정규직", "known", ["e1"]), location=fact("서울", "known", ["e1"]),
                headcount=fact(2, "known", ["e1"]), requirements=[], preferred=[fact("Python 가능", "known", ["e1"])])
    label = {key: fact() for key in ("title", "company_name", "company_type", "application_url")}
    label.update(schema_version="posting-extract.v3", jobs=[role],
                 start={"raw": fact(), "precision": "unknown"}, end={"raw": fact(), "precision": "unknown"},
                 questions={"status": "complete", "items": []}, evidence=[evidence], issues=[])
    job = {"id": 1, "source": "test", "source_id": "one", "url": "https://example.com/job/1",
           "raw": "{}", "html": f"<p>{text}</p>"}
    analysis = {"status": "ok", "inputMatchesPosting": True, "label": label,
                "model": "team-8b", "run": "stored-run", "lookupState": "stored",
                "inputSnapshotVerified": True, "publicationAllowed": True}
    return job, analysis


def field(result, key):
    return next(item for item in result["fields"] if item["key"] == key)


def test_maps_six_fields_without_exposing_original_or_mutating_input():
    job, analysis = sample()
    original = copy.deepcopy((job, analysis))
    result = project(job, analysis)
    assert (job, analysis) == original
    assert len(result["fields"]) == 16
    for key, expected in {"occupation": "개발자", "career": "신입", "employment": "정규직",
                          "location": "서울", "headcount": "2명", "preferred": "Python 가능"}.items():
        item = field(result, key)
        assert item["status"] == "known"
        assert item["values"][0]["text"] == expected
        assert item["values"][0]["sourcePath"].startswith("analysis.label.jobs[0].")
    assert field(result, "salary")["status"] == "unknown"
    assert field(result, "salary")["states"] == [{"position": "개발자", "status": "unknown"}]
    assert result["blocks"] == result["images"] == result["warnings"] == []
    assert result["analysis"]["inputSnapshotVerified"] is False
    assert result["analysis"]["publicationAllowed"] is False
    assert result["analysis"]["model"] == "team-8b"
    assert result["displaySource"] == "team_analysis"


@pytest.mark.parametrize("status", ["pending", "failed", "running"])
def test_does_not_turn_incomplete_analysis_into_success(status):
    job, analysis = sample()
    analysis["status"] = status
    with pytest.raises(ValueError):
        project(job, analysis)


@pytest.mark.parametrize("matches", [False, None, "true"])
def test_requires_source_identity_match(matches):
    job, analysis = sample()
    analysis["inputMatchesPosting"] = matches
    with pytest.raises(ValueError):
        project(job, analysis)


@pytest.mark.parametrize("mutation", ["missing_ref", "duplicate_evidence", "known_null", "negative_headcount"])
def test_rejects_invalid_model_payload(mutation):
    job, analysis = sample()
    label = analysis["label"]
    if mutation == "missing_ref":
        label["jobs"][0]["name"]["evidence_ids"] = ["missing"]
    elif mutation == "duplicate_evidence":
        label["evidence"].append(copy.deepcopy(label["evidence"][0]))
    elif mutation == "known_null":
        label["jobs"][0]["name"]["value"] = None
    else:
        label["jobs"][0]["headcount"]["value"] = -1
    with pytest.raises(InvalidOutput):
        project(job, analysis)


@pytest.mark.parametrize("mutation", ["image", "unverified", "old_text", "negative_span", "script_only"])
def test_does_not_display_known_without_current_text_evidence(mutation):
    job, analysis = sample()
    evidence = analysis["label"]["evidence"][0]
    if mutation == "image":
        evidence.update(kind="image", document_id=None, start=None, end=None, verified=False)
    elif mutation == "unverified":
        evidence["verified"] = False
    elif mutation == "old_text":
        job["html"] = "<p>다른 공고 내용입니다.</p>"
    elif mutation == "negative_span":
        evidence["start"] = -1
    else:
        job["html"] = f"<script>{evidence['quote']}</script><p>다른 공고 내용입니다.</p>"
    result = project(job, analysis)
    assert all(not item["values"] for item in result["fields"])
    assert field(result, "career")["status"] == "unknown"


def test_preserves_distinct_fact_states():
    job, analysis = sample()
    label = analysis["label"]
    second = copy.deepcopy(label["evidence"][0])
    second["id"] = "e2"
    label["evidence"].append(second)
    label["jobs"][0].update(career_level=fact(state="not_stated"), location=fact(state="unknown"),
                            employment_type=fact(state="conflicting", refs=["e1", "e2"]),
                            headcount=fact(state="not_applicable", refs=["e1"]))
    result = project(job, analysis)
    assert field(result, "career")["status"] == "not_stated"
    assert field(result, "location")["status"] == "unknown"
    assert field(result, "employment")["status"] == "conflicting"
    assert field(result, "headcount")["status"] == "not_applicable"


def test_preserves_duplicate_job_names_and_per_job_unknown():
    job, analysis = sample()
    other = copy.deepcopy(analysis["label"]["jobs"][0])
    other["location"] = fact(state="not_stated")
    analysis["label"]["jobs"].append(other)
    result = project(job, analysis)
    assert result["positions"] == ["개발자 · 1번", "개발자 · 2번"]
    assert field(result, "location")["values"][0]["position"] == "개발자 · 1번"
    assert field(result, "location")["states"][1] == {"position": "개발자 · 2번", "status": "not_stated"}


def test_only_supplements_explicit_grounded_education_and_career_requirement():
    job, analysis = sample()
    analysis["label"]["jobs"][0]["career_level"] = fact("경력", "known", ["e1"])
    analysis["label"]["jobs"][0]["requirements"] = [
        fact("학력무관", "known", ["e1"]), fact("경력 3년 이상", "known", ["e1"]),
        fact("석사 우대", "known", ["e1"]), fact("박사 이상", "known", ["e1"]),
    ]
    result = project(job, analysis)
    assert [item["text"] for item in field(result, "education")["values"]] == ["학력무관"]
    assert [item["text"] for item in field(result, "career")["values"]] == ["경력", "경력 3년 이상"]


@pytest.mark.parametrize("qualification,expected", [
    ("전문학사 이상", "전문학사 이상"),
    ("학력 : 전문학사 이상", "학력 : 전문학사 이상"),
    ("전문학사 이상 (컴퓨터공학 및 관련 전공 우대)", "전문학사 이상"),
    ("전문학사 우대", None),
    ("전문학사 이상 (우대)", None),
    ("석사 우대 (관련 전공 우대)", None),
])
def test_projects_only_source_backed_required_degree_prefix(qualification, expected):
    job, analysis = sample()
    source_html = job["html"]
    job["html"] += f"<p>{qualification}</p>"
    analysis["label"]["evidence"].append({"id": "degree", "kind": "text", "document_id": "body", "start": 0,
                                          "end": len(qualification), "quote": qualification, "verified": True})
    analysis["label"]["jobs"][0]["requirements"] = [fact(qualification, "known", ["degree"])]
    original = copy.deepcopy(analysis)
    education = field(project(job, analysis), "education")
    assert [item["text"] for item in education["values"]] == ([expected] if expected else [])
    assert education["status"] == ("known" if expected else "unknown")
    assert analysis == original
    job["html"] = source_html
    assert field(project(job, analysis), "education")["values"] == []


def degree_with_preferred_major():
    job, analysis = sample()
    major = "컴퓨터공학 및 관련 전공 우대"
    qualification = f"전문학사 이상 ({major})"
    job["html"] += f"<p>{qualification}</p>"
    analysis["label"]["evidence"].append({"id": "degree", "kind": "text", "document_id": "body", "start": 0,
                                          "end": len(qualification), "quote": qualification, "verified": True})
    analysis["label"]["jobs"][0]["requirements"] = [fact(qualification, "known", ["degree"])]
    return job, analysis, major


@pytest.mark.parametrize("already_present", [False, True])
def test_required_degree_keeps_verified_major_preference_without_duplicate(already_present):
    job, analysis, major = degree_with_preferred_major()
    if already_present:
        analysis["label"]["jobs"][0]["preferred"].append(fact(major, "known", ["degree"]))
    original = copy.deepcopy((job, analysis))
    result = project(job, analysis)
    matching = [value for value in field(result, "preferred")["values"] if value["text"] == major]
    assert len(matching) == 1
    if not already_present:
        assert matching[0]["sourcePath"] == "analysis.label.jobs[0].requirements[0]"
    assert field(result, "education")["values"][0]["text"] == "전문학사 이상"
    assert (job, analysis) == original


@pytest.mark.parametrize("state", ["unknown", "conflicting"])
def test_projected_major_does_not_hide_existing_preference_uncertainty(state):
    job, analysis, major = degree_with_preferred_major()
    refs = ["e1", "degree"] if state == "conflicting" else []
    analysis["label"]["jobs"][0]["preferred"] = [fact(state=state, refs=refs)]
    preferred = field(project(job, analysis), "preferred")
    assert preferred["status"] == state
    assert [value["text"] for value in preferred["values"]] == [major]


@pytest.mark.parametrize("mutation", ["unverified", "missing_source", "fabricated_major", "optional_degree"])
def test_major_projection_requires_current_source_and_required_degree(mutation):
    job, analysis, major = degree_with_preferred_major()
    evidence = analysis["label"]["evidence"][-1]
    if mutation == "unverified":
        evidence["verified"] = False
    elif mutation == "missing_source":
        job["html"] = job["html"].replace(major, "일반 안내")
    elif mutation == "fabricated_major":
        evidence["quote"] = "전문학사 이상"
        evidence["end"] = len(evidence["quote"])
    else:
        qualification = f"전문학사 우대 ({major})"
        job["html"] = job["html"].replace("전문학사 이상", "전문학사 우대")
        evidence.update(quote=qualification, end=len(qualification))
        analysis["label"]["jobs"][0]["requirements"][0]["value"] = qualification
    result = project(job, analysis)
    assert major not in [value["text"] for value in field(result, "preferred")["values"]]
    if mutation == "optional_degree":
        assert field(result, "education")["values"] == []


def test_major_preference_duplicate_check_stays_within_its_role():
    job, analysis, major = degree_with_preferred_major()
    other = copy.deepcopy(analysis["label"]["jobs"][0])
    other["requirements"] = []
    other["preferred"] = [fact(major, "known", ["degree"])]
    analysis["label"]["jobs"].append(other)
    original = copy.deepcopy(analysis)
    result = project(job, analysis)
    matches = [value for value in field(result, "preferred")["values"] if value["text"] == major]
    assert {value["position"] for value in matches} == set(result["positions"])
    assert len(matches) == 2
    assert [value["position"] for value in field(result, "education")["values"]] == [result["positions"][0]]
    assert analysis == original


def test_never_scans_html_for_unmodeled_fields():
    job, analysis = sample()
    job["html"] += "<h2>개발자</h2><p>급여: 연봉 5,000만원</p><h2>디자이너</h2><p>급여: 연봉 3,000만원</p>"
    result = project(job, analysis)
    assert field(result, "salary")["values"] == []
    assert field(result, "salary")["status"] == "unknown"


def test_can_use_current_raw_evidence_without_reading_url_or_script():
    job, analysis = sample()
    job["raw"] = json.dumps({"description": analysis["label"]["evidence"][0]["quote"]})
    job["html"] = "<p>다른 안내</p>"
    assert field(project(job, analysis), "career")["status"] == "known"


def test_structured_supplement_is_single_role_only():
    job, analysis = sample()
    job.update(source="group:kakao", raw=json.dumps({"freeTextFlag": False, "workTypeName": "주 5일"}))
    single = project(job, analysis)
    assert field(single, "workSchedule")["values"][0]["text"] == "주 5일"
    assert field(single, "workSchedule")["values"][0]["sourcePath"] == "raw.workTypeName"
    analysis["label"]["jobs"].append(copy.deepcopy(analysis["label"]["jobs"][0]))
    multiple = project(job, analysis)
    assert field(multiple, "workSchedule")["values"] == []


def test_structured_helper_is_distinct_from_model_result_and_does_not_map_codes():
    job, _ = sample()
    job["raw"] = json.dumps({"@type": "JobPosting", "employmentType": "FULL_TIME"})
    result = project_structured(job)
    assert result["displaySource"] == "structured_source"
    assert field(result, "employment")["values"][0]["text"] == "FULL_TIME"
    assert result["blocks"] == result["warnings"] == []
    assert "status" not in result["analysis"]


def test_image_posting_has_no_table_even_when_analysis_exists():
    job, analysis = sample()
    job["html"] = '<img src="https://example.com/recruitment.png" width="600" height="1200">'
    result = project(job, analysis)
    assert result["inputType"] == "image"
    assert result["fields"] == result["blocks"] == result["images"] == result["positions"] == []
    assert result["displaySource"] == "original_images"


def test_zero_headcount_is_not_treated_as_missing():
    job, analysis = sample()
    analysis["label"]["jobs"][0]["headcount"]["value"] = 0
    analysis["label"]["evidence"][0]["quote"] = analysis["label"]["evidence"][0]["quote"].replace("2명", "0명")
    job["html"] = job["html"].replace("2명", "0명")
    assert field(project(job, analysis), "headcount")["values"][0]["text"] == "0명"
