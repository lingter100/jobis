"""유일한 원문 인용 연결의 합성 회귀. 모델 값과 원본 JSON은 보존한다."""

import copy
import hashlib
import importlib
import json
from pathlib import Path

import pytest
from test_posting_table import fact
from test_posting_work_conditions import VALUES, raw_input


@pytest.fixture
def modules(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).parents[2] / "notebooks/posting_extract"))
    return importlib.import_module("evidence_alignment"), importlib.import_module("extract_v4")


def broken_duties():
    raw, item = raw_input()
    raw["jobs"][0]["duties"][0]["evidence_ids"] = ["e_salary"]
    return raw, item


def test_unique_source_repairs_only_refs_with_sanitized_provenance(modules):
    alignment, extractor = modules
    raw, item = broken_duties()
    original = copy.deepcopy((raw, item))
    original_text = json.dumps(raw, ensure_ascii=False, indent=2)
    result, repairs = alignment.align(original_text, item)
    assembled = json.loads(result)
    label, stats = extractor.postprocess(result, item)
    assert (raw, item) == original
    assert json.loads(original_text) == raw
    assert label["jobs"][0]["duties"][0]["value"] == VALUES["duties"]
    assert stats["work_conditions_downgraded"] == 0
    assert len(repairs) == 1
    repair = repairs[0]
    assert repair["path"] == "jobs[0].duties[0]"
    assert repair["previous_refs"] == ["e_salary"]
    assert repair["new_refs"] == assembled["jobs"][0]["duties"][0]["evidence_ids"]
    assert item["text"][repair["start"]:repair["end"]] == VALUES["duties"]
    digest = hashlib.sha256(VALUES["duties"].encode("utf-8")).hexdigest()
    assert repair["value_sha256"] == repair["quote_sha256"] == digest
    assert VALUES["duties"] not in json.dumps(repairs, ensure_ascii=False)
    assert assembled["evidence"][:-1] == raw["evidence"]
    restored = copy.deepcopy(assembled)
    restored["evidence"].pop()
    restored["jobs"][0]["duties"][0]["evidence_ids"] = ["e_salary"]
    assert restored == raw


@pytest.mark.parametrize("mode", ["valid", "ambiguous", "fabricated", "control", "whitespace_changed", "unknown"])
def test_no_alignment_preserves_original_raw_bytes(modules, mode):
    alignment, _ = modules
    raw, item = raw_input() if mode == "valid" else broken_duties()
    if mode == "ambiguous":
        item["text"] += "\n" + VALUES["duties"]
    elif mode == "fabricated":
        raw["jobs"][0]["duties"][0]["value"] = "원문에 없는 새로운 담당업무"
    elif mode == "control":
        raw["jobs"][0]["duties"][0]["value"] = "제품\x01품질검사"
        item["text"] += "\n제품\x01품질검사"
    elif mode == "whitespace_changed":
        raw["jobs"][0]["duties"][0]["value"] = VALUES["duties"].replace(" ", "  ")
    elif mode == "unknown":
        raw["jobs"][0]["duties"] = [fact()]
    text = json.dumps(raw, ensure_ascii=False, indent=3) + "\n"
    result, repairs = alignment.align(text, item)
    assert result == text
    assert repairs == []


def test_valid_existing_evidence_is_kept_even_when_value_occurs_twice(modules):
    alignment, _ = modules
    raw, item = raw_input()
    item["text"] += "\n" + VALUES["duties"]
    text = json.dumps(raw)
    assert alignment.align(text, item) == (text, [])


def test_multiple_roles_are_not_aligned_even_with_a_unique_source_occurrence(modules):
    alignment, _ = modules
    raw, item = broken_duties()
    other, _ = raw_input()
    raw["jobs"].append(other["jobs"][0])
    assert item["text"].count(VALUES["duties"]) == 1
    text = json.dumps(raw, ensure_ascii=False, indent=2) + "\n"
    assert alignment.align(text, item) == (text, [])


def test_forged_evidence_containing_real_value_is_not_trusted(modules):
    alignment, extractor = modules
    raw, item = raw_input()
    raw["evidence"][-1]["quote"] = "만들어낸 접두어 " + VALUES["duties"]
    text = json.dumps(raw)
    result, repairs = alignment.align(text, item)
    assert len(repairs) == 1
    assembled = json.loads(result)
    assert assembled["evidence"][-2] == raw["evidence"][-1]
    assert assembled["evidence"][-1]["quote"] == VALUES["duties"]
    label, _ = extractor.postprocess(result, item)
    assert label["jobs"][0]["duties"][0]["value"] == VALUES["duties"]


@pytest.mark.parametrize("qualifier", ["미제공", "미지급", "불가", "불포함", "제외", "없음", "별도"])
def test_alignment_cannot_strip_same_clause_negative_qualifier(modules, qualifier):
    alignment, _ = modules
    raw, item = raw_input()
    raw["jobs"][0]["benefits"] = [fact("기숙사", "known", ["e_salary"])]
    item["text"] = item["text"].replace(VALUES["benefits"], f"기숙사 {qualifier}, 중식 제공")
    text = json.dumps(raw)
    assert alignment.align(text, item) == (text, [])


@pytest.mark.parametrize("separator", [",", ";", "\n", "*", "•"])
def test_negative_clause_does_not_block_separate_positive_fact(modules, separator):
    alignment, _ = modules
    raw, item = raw_input()
    raw["jobs"][0]["benefits"] = [fact("중식 제공", "known", ["e_salary"])]
    item["text"] = item["text"].replace(VALUES["benefits"], "기숙사 미제공" + separator + "중식 제공")
    result, repairs = alignment.align(json.dumps(raw), item)
    assert len(repairs) == 1
    assert json.loads(result)["jobs"][0]["benefits"][0]["value"] == "중식 제공"


def test_alignment_preserves_negative_when_model_value_already_contains_it(modules):
    alignment, _ = modules
    raw, item = raw_input()
    raw["jobs"][0]["benefits"] = [fact("기숙사 미제공", "known", ["e_salary"])]
    result, repairs = alignment.align(json.dumps(raw), item)
    assert len(repairs) == 1
    assert json.loads(result)["evidence"][-1]["quote"] == "기숙사 미제공"


def test_alignment_never_reclassifies_or_fills_omitted_fields(modules):
    alignment, extractor = modules
    raw, item = raw_input()
    raw["jobs"][0]["insurance"].append(copy.deepcopy(raw["jobs"][0]["severance"]))
    raw["jobs"][0]["benefits"] = [fact(state="not_stated")]
    text = json.dumps(raw)
    assert alignment.align(text, item) == (text, [])
    with pytest.raises(ValueError, match="semantic_validation"):
        extractor.postprocess(text, item)


def test_alignment_ignores_location_enum_and_other_inferred_strings(modules):
    alignment, _ = modules
    raw, item = raw_input()
    for key, value in (("location", "서울"), ("career_level", "신입"), ("employment_type", "정규직")):
        raw["jobs"][0][key] = fact(value, "known", ["e_salary"])
    text = json.dumps(raw)
    assert alignment.align(text, item) == (text, [])


def test_multiple_repairs_have_unique_ids_and_keep_existing_evidence(modules):
    alignment, extractor = modules
    raw, item = broken_duties()
    raw["jobs"][0]["salary"]["evidence_ids"] = ["e_insurance"]
    reserved = copy.deepcopy(raw["evidence"][0])
    reserved["id"] = f"alignment_{len(raw['evidence']) + 2}"
    raw["evidence"].append(reserved)
    original_evidence = copy.deepcopy(raw["evidence"])
    result, repairs = alignment.align(json.dumps(raw), item)
    assert len(repairs) == 2
    assembled = json.loads(result)
    ids = [entry["id"] for entry in assembled["evidence"]]
    assert len(set(ids)) == len(ids)
    assert assembled["evidence"][:len(original_evidence)] == original_evidence
    new_refs = [ref for repair in repairs for ref in repair["new_refs"]]
    assert len(set(new_refs)) == 2
    assert not set(new_refs) & {entry["id"] for entry in original_evidence}
    extractor.postprocess(result, item)


def test_name_can_be_aligned_without_replacing_model_value(modules):
    alignment, extractor = modules
    raw, item = raw_input()
    raw["jobs"][0]["name"]["evidence_ids"] = ["e_salary"]
    result, repairs = alignment.align(json.dumps(raw), item)
    assert repairs[0]["path"] == "jobs[0].name"
    label, _ = extractor.postprocess(result, item)
    assert label["jobs"][0]["name"]["value"] == raw["jobs"][0]["name"]["value"]


@pytest.mark.parametrize("mutation", ["legacy", "missing_field", "duplicate_key"])
def test_alignment_keeps_strict_v4_raw_contract(modules, mutation):
    alignment, _ = modules
    raw, item = broken_duties()
    if mutation == "legacy":
        raw["schema_version"] = "posting-extract.v3"
    elif mutation == "missing_field":
        del raw["jobs"][0]["duties"]
    text = json.dumps(raw)
    if mutation == "duplicate_key":
        text = text.replace('"schema_version":', '"schema_version":"posting-extract.v4","schema_version":', 1)
    with pytest.raises(ValueError):
        alignment.align(text, item)


@pytest.mark.parametrize("canonical,value", [("severance", "퇴직금"), ("severance", VALUES["severance"]),
                                             ("insurance", VALUES["insurance"])])
def test_exact_canonical_duplicate_removed_without_any_other_change(modules, canonical, value):
    alignment, extractor = modules
    raw, item = raw_input()
    source_fact = raw["jobs"][0][canonical]
    if canonical == "insurance":
        source_fact = source_fact[0]
    item["text"] = item["text"].replace(source_fact["value"], value)
    source_fact["value"] = value
    for entry in raw["evidence"]:
        if entry["id"] in source_fact["evidence_ids"]:
            entry["quote"] = value
    duplicate = copy.deepcopy(source_fact)
    raw["jobs"][0]["benefits"].append(duplicate)
    original = copy.deepcopy((raw, item))
    text = json.dumps(raw, ensure_ascii=False, indent=2)
    with pytest.raises(ValueError, match="classification"):
        extractor.postprocess(text, item)
    result, repairs = alignment.deduplicate(text, item)
    repaired = json.loads(result)
    assert (raw, item) == original
    assert len(repairs) == 1
    expected_path = "jobs[0].severance" if canonical == "severance" else "jobs[0].insurance[0]"
    serialized = json.dumps(duplicate, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    assert repairs == [{"kind": "remove_duplicate", "path": "jobs[0].benefits[1]",
                        "canonical_path": expected_path,
                        "removed_fact_sha256": hashlib.sha256(serialized.encode("utf-8")).hexdigest()}]
    assert duplicate["value"] not in json.dumps(repairs, ensure_ascii=False)
    expected = copy.deepcopy(raw)
    expected["jobs"][0]["benefits"].pop()
    assert repaired == expected
    extractor.postprocess(result, item)


def test_deduplication_can_leave_empty_benefits_without_inventing_unknown_fact(modules):
    alignment, extractor = modules
    raw, item = raw_input()
    item["text"] = item["text"].replace(VALUES["benefits"], "")
    raw["jobs"][0]["benefits"] = [copy.deepcopy(raw["jobs"][0]["severance"])]
    result, repairs = alignment.deduplicate(json.dumps(raw), item)
    assert len(repairs) == 1
    assert json.loads(result)["jobs"][0]["benefits"] == []
    label, _ = extractor.postprocess(result, item)
    assert label["jobs"][0]["benefits"] == []


@pytest.mark.parametrize("mode", ["near_match", "negative", "ambiguous", "no_canonical", "multi_role",
                                 "benefit_unsupported", "canonical_unsupported", "not_known", "no_pattern"])
def test_deduplication_does_not_resolve_ambiguous_or_unverified_classification(modules, mode):
    alignment, _ = modules
    raw, item = raw_input()
    duplicate = copy.deepcopy(raw["jobs"][0]["severance"])
    raw["jobs"][0]["benefits"].append(duplicate)
    if mode == "near_match":
        duplicate["value"] = "퇴직연금"
    elif mode == "negative":
        item["text"] = item["text"].replace(VALUES["severance"], VALUES["severance"] + " 미제공")
    elif mode == "ambiguous":
        item["text"] += "\n" + VALUES["severance"]
    elif mode == "no_canonical":
        raw["jobs"][0]["severance"] = fact(state="not_stated")
    elif mode == "multi_role":
        raw["jobs"].append(copy.deepcopy(raw["jobs"][0]))
    elif mode == "benefit_unsupported":
        duplicate["evidence_ids"] = ["e_salary"]
    elif mode == "canonical_unsupported":
        raw["jobs"][0]["severance"]["evidence_ids"] = ["e_salary"]
    elif mode == "not_known":
        raw["jobs"][0]["benefits"][-1] = fact()
    else:
        duplicate["value"] = "기타 지원제도"
        raw["jobs"][0]["severance"]["value"] = duplicate["value"]
        raw["evidence"].append({"id": "misc", "source": "text", "quote": duplicate["value"]})
        duplicate["evidence_ids"] = ["misc"]
        raw["jobs"][0]["severance"]["evidence_ids"] = ["misc"]
        item["text"] += "\n" + duplicate["value"]
    text = json.dumps(raw, ensure_ascii=False, indent=3) + "\n"
    assert alignment.deduplicate(text, item) == (text, [])


@pytest.mark.parametrize("key", ["requirements", "preferred"])
def test_qualification_refs_can_be_aligned_without_changing_technical_content(modules, key):
    alignment, _ = modules
    raw, item = raw_input()
    value = "Java/Spring Boot 개발 및 PostgreSQL 운영 경험"
    item["text"] += "\n" + value
    raw["jobs"][0][key] = [fact(value, "known", ["e_salary"])]
    result, repairs = alignment.align(json.dumps(raw), item)
    assert len(repairs) == 1
    assert repairs[0]["path"] == f"jobs[0].{key}[0]"
    assembled = json.loads(result)
    assert assembled["jobs"][0][key][0]["value"] == value
    assert assembled["evidence"][-1]["quote"] == value
    assert assembled["jobs"][0][key][0]["evidence_ids"] == [assembled["evidence"][-1]["id"]]


@pytest.mark.parametrize("key", ["requirements", "preferred"])
@pytest.mark.parametrize("mode", ["ambiguous", "inexact", "negative", "omitted"])
def test_qualification_alignment_does_not_invent_or_reinterpret_content(modules, key, mode):
    alignment, _ = modules
    raw, item = raw_input()
    value = "테스트 자동화 경험"
    item["text"] += "\n" + value
    raw["jobs"][0][key] = [fact(value, "known", ["e_salary"])]
    if mode == "ambiguous":
        item["text"] += "\n" + value
    elif mode == "inexact":
        raw["jobs"][0][key][0]["value"] = "테스트 자동화 경력"
    elif mode == "negative":
        item["text"] += " 없음"
    else:
        raw["jobs"][0][key] = []
    text = json.dumps(raw, ensure_ascii=False, indent=2)
    assert alignment.align(text, item) == (text, [])


def category_duplicate(category):
    raw, item = raw_input()
    if category == "schedule":
        canonical = "work_hours"
        target = "benefits"
        value = "주 5일제 근무: 유연한 출근시간 적용"
        source_fact = raw["jobs"][0][canonical]
        item["text"] = item["text"].replace(source_fact["value"], value)
        source_fact["value"] = value
        for entry in raw["evidence"]:
            if entry["id"] in source_fact["evidence_ids"]:
                entry["quote"] = value
    else:
        canonical = "benefits"
        target = "preferred"
        value = "주말 및 휴무일 근무시 특근 수당 지급"
        item["text"] += "\n" + value
        raw["evidence"].append({"id": "allowance", "source": "text", "quote": value})
        source_fact = fact(value, "known", ["allowance"])
        raw["jobs"][0][canonical].append(source_fact)
    duplicate = copy.deepcopy(source_fact)
    raw["jobs"][0][target].append(duplicate)
    return raw, item, canonical, target, source_fact, duplicate


@pytest.mark.parametrize("category", ["schedule", "allowance"])
def test_source_grounded_cross_category_duplicates_preserve_canonical_and_evidence(modules, category):
    alignment, _ = modules
    raw, item, canonical, target, source_fact, duplicate = category_duplicate(category)
    text = json.dumps(raw, ensure_ascii=False)
    result, repairs = alignment.deduplicate(text, item)
    expected = copy.deepcopy(raw)
    expected["jobs"][0][target].pop()
    assert json.loads(result) == expected
    canonical_path = "jobs[0].work_hours" if canonical == "work_hours" else "jobs[0].benefits[1]"
    index = len(raw["jobs"][0][target]) - 1
    assert repairs == [{"kind": "remove_duplicate", "path": f"jobs[0].{target}[{index}]",
                        "canonical_path": canonical_path,
                        "removed_fact_sha256": hashlib.sha256(json.dumps(
                            duplicate, ensure_ascii=False, sort_keys=True, separators=(",", ":")
                        ).encode()).hexdigest()}]
    assert source_fact["value"] not in json.dumps(repairs, ensure_ascii=False)
    assert json.loads(text) == raw


@pytest.mark.parametrize("category", ["schedule", "allowance"])
@pytest.mark.parametrize("mode", ["near_match", "mixed", "ambiguous", "negative",
                                 "unverified_canonical", "unverified_duplicate", "multi_role"])
def test_cross_category_duplicates_keep_ambiguous_and_partially_matching_facts(modules, category, mode):
    alignment, _ = modules
    raw, item, _, _, source_fact, duplicate = category_duplicate(category)
    if mode == "near_match":
        duplicate["value"] = source_fact["value"].split(":")[0] if category == "schedule" else "특근 수당 지급"
    elif mode == "mixed":
        duplicate["value"] += ", 연차 제공"
        item["text"] += ", 연차 제공"
    elif mode == "ambiguous":
        item["text"] += "\n" + source_fact["value"]
    elif mode == "negative":
        item["text"] = item["text"].replace(source_fact["value"], source_fact["value"] + " 별도 협의")
    elif mode == "unverified_canonical":
        source_fact["evidence_ids"] = ["e_salary"]
    elif mode == "unverified_duplicate":
        duplicate["evidence_ids"] = ["e_salary"]
    else:
        raw["jobs"].append(copy.deepcopy(raw["jobs"][0]))
    text = json.dumps(raw, ensure_ascii=False, indent=2)
    assert alignment.deduplicate(text, item) == (text, [])


@pytest.mark.parametrize("value", ["특근 수당 지급 업무 경험자", "특근 수당 지급 지식 보유자",
                                  "특근 수당 지급 경험 우대", "주 5일 근무, 특근 수당 지급"])
def test_allowance_cleanup_does_not_delete_candidate_qualifications_or_mixed_schedule(modules, value):
    alignment, _ = modules
    raw, item, _, _, source_fact, duplicate = category_duplicate("allowance")
    item["text"] = item["text"].replace(source_fact["value"], value)
    source_fact["value"] = duplicate["value"] = value
    raw["evidence"][-1]["quote"] = value
    text = json.dumps(raw, ensure_ascii=False)
    assert alignment.deduplicate(text, item) == (text, [])


def test_schedule_cleanup_cannot_delete_leave_embedded_in_same_fact(modules):
    alignment, _ = modules
    raw, item, _, _, source_fact, duplicate = category_duplicate("schedule")
    value = "주5일제, 연차제도, 반차제도, 출산휴가"
    item["text"] = item["text"].replace(source_fact["value"], value)
    source_fact["value"] = duplicate["value"] = value
    for entry in raw["evidence"]:
        if entry["id"] in source_fact["evidence_ids"]:
            entry["quote"] = value
    text = json.dumps(raw, ensure_ascii=False)
    assert alignment.deduplicate(text, item) == (text, [])


def preference_duplicate():
    raw, item = raw_input()
    value = "공공기관 SI 또는 O&M(운영·유지보수) 사업 수행 경험 우대"
    item["text"] += "\n" + value
    raw["evidence"].append({"id": "preference", "source": "text", "quote": value})
    preferred = fact(value, "known", ["preference"])
    requirement = copy.deepcopy(preferred)
    raw["jobs"][0]["preferred"].append(preferred)
    raw["jobs"][0]["requirements"].append(requirement)
    return raw, item, preferred, requirement


def test_pure_preference_duplicate_is_removed_from_requirements_only(modules):
    alignment, _ = modules
    raw, item, _, requirement = preference_duplicate()
    text = json.dumps(raw, ensure_ascii=False)
    result, repairs = alignment.deduplicate(text, item)
    expected = copy.deepcopy(raw)
    expected["jobs"][0]["requirements"].pop()
    assert json.loads(result) == expected
    index = len(raw["jobs"][0]["requirements"]) - 1
    canonical_index = len(raw["jobs"][0]["preferred"]) - 1
    assert repairs == [{"kind": "remove_duplicate", "path": f"jobs[0].requirements[{index}]",
                        "canonical_path": f"jobs[0].preferred[{canonical_index}]",
                        "removed_fact_sha256": hashlib.sha256(json.dumps(
                            requirement, ensure_ascii=False, sort_keys=True, separators=(",", ":")
                        ).encode()).hexdigest()}]
    assert json.loads(text) == raw


@pytest.mark.parametrize("mode", ["near_match", "ambiguous", "negative", "no_canonical",
                                 "unverified_canonical", "unverified_duplicate", "multi_role"])
def test_pure_preference_cleanup_requires_proven_canonical_fact(modules, mode):
    alignment, _ = modules
    raw, item, preferred, requirement = preference_duplicate()
    if mode == "near_match":
        requirement["value"] = "사업 수행 경험 우대"
    elif mode == "ambiguous":
        item["text"] += "\n" + preferred["value"]
    elif mode == "negative":
        item["text"] += " 제외"
    elif mode == "no_canonical":
        raw["jobs"][0]["preferred"].pop()
    elif mode == "unverified_canonical":
        preferred["evidence_ids"] = ["e_salary"]
    elif mode == "unverified_duplicate":
        requirement["evidence_ids"] = ["e_salary"]
    else:
        raw["jobs"].append(copy.deepcopy(raw["jobs"][0]))
    text = json.dumps(raw, ensure_ascii=False, indent=2)
    assert alignment.deduplicate(text, item) == (text, [])


@pytest.mark.parametrize("value", ["전문학사 이상 (관련 전공 우대)", "Java 필수, Python 경험 우대",
                                  "학력무관; 관련 경험 우대", "자격요건: 실무 경험 우대",
                                  "필수 경력 및 추가 경험 우대", "경력 3년 이상 경험 우대",
                                  "실무경력 요구, 추가 자격 우대", "Java 개발 경험 우대 및 필수"])
def test_mixed_mandatory_requirements_are_not_deleted_as_preferences(modules, value):
    alignment, _ = modules
    raw, item, preferred, requirement = preference_duplicate()
    item["text"] = item["text"].replace(preferred["value"], value)
    preferred["value"] = requirement["value"] = value
    raw["evidence"][-1]["quote"] = value
    text = json.dumps(raw, ensure_ascii=False)
    assert alignment.deduplicate(text, item) == (text, [])


def test_multiple_category_removals_preserve_original_canonical_path_when_index_shifts(modules):
    alignment, _ = modules
    raw, item, _, _, _, _ = category_duplicate("allowance")
    value = "테스트 자동화 경험 우대"
    item["text"] += "\n" + value
    raw["evidence"].append({"id": "pure_preference", "source": "text", "quote": value})
    preferred = fact(value, "known", ["pure_preference"])
    raw["jobs"][0]["preferred"].append(preferred)
    raw["jobs"][0]["requirements"].append(copy.deepcopy(preferred))
    canonical_index = len(raw["jobs"][0]["preferred"]) - 1
    result, repairs = alignment.deduplicate(json.dumps(raw), item)
    assert len(repairs) == 2
    assert repairs[1]["canonical_path"] == f"jobs[0].preferred[{canonical_index}]"
    assert json.loads(result)["jobs"][0]["preferred"][canonical_index - 1] == preferred
    expected = copy.deepcopy(raw)
    expected["jobs"][0]["preferred"].pop(canonical_index - 1)
    expected["jobs"][0]["requirements"].pop()
    assert json.loads(result) == expected
