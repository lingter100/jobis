"""근무조건 확장 계약·SQL·표 연결의 합성 회귀. 실제 GPU 성능 검증은 아니다."""

import copy
import importlib
import json
import re
from datetime import datetime
from pathlib import Path

import pytest
from conftest import NOW, refresh
from test_posting_table import fact, field, sample

from app.ai import central_analysis
from app.ai.posting_intake import adapt_v3
from app.ai.posting_table import project
from app.ai.v3_payload import WORK_LISTS, WORK_SCALARS, InvalidOutput, validate_label
from collector import analysis, db

VALUES = {
    "salary": "연봉 4,000~5,000만원 (세전, 수습 3개월 90%)",
    "work_hours": "주 5일 09:00~18:00 (휴게 12:00~13:00)",
    "severance": "퇴직연금 DC형",
    "insurance": "4대보험",
    "benefits": "기숙사 미제공, 중식 제공",
    "duties": "제품 품질검사 및 고객사 대응",
}
KEYS = {"work_hours": "workHours", **{key: key for key in VALUES if key != "work_hours"}}


@pytest.fixture
def extractor(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).parents[2] / "notebooks/posting_extract"))
    return importlib.import_module("extract_v4")


def extended():
    job, result = sample()
    label = result["label"]
    label["schema_version"] = "posting-extract.v4"
    for key, value in VALUES.items():
        ref = "e_" + key
        label["evidence"].append({"id": ref, "kind": "text", "document_id": "body", "start": 0,
                                  "end": len(value), "quote": value, "verified": True})
        value_fact = fact(value, "known", [ref])
        label["jobs"][0][key] = [value_fact] if key in WORK_LISTS else value_fact
        job["html"] += f"<p>{value}</p>"
    return job, result


def raw_input():
    job, result = extended()
    label = copy.deepcopy(result["label"])
    text = "\n".join(e["quote"] for e in label["evidence"])
    label["evidence"] = [{"id": e["id"], "source": "text", "quote": e["quote"]} for e in label["evidence"]]
    return label, {"source": job["source"], "text": text, "tiles": []}


def test_producer_preserves_v3_and_all_six_values(extractor, tmp_path):
    legacy = importlib.import_module("extract_v3")
    before = copy.deepcopy(legacy.MODEL_SCHEMA)
    raw, item = raw_input()
    label, stats = extractor.postprocess(json.dumps(raw), item)
    validate_label(label)
    assert stats["work_conditions_downgraded"] == 0
    assert legacy.MODEL_SCHEMA == before
    assert set(raw["jobs"][0]) == set(extractor.MODEL_SCHEMA["properties"]["jobs"]["items"]["required"])
    assert not set(VALUES) & set(legacy.MODEL_SCHEMA["properties"]["jobs"]["items"]["properties"])
    old = copy.deepcopy(raw)
    old["schema_version"] = "posting-extract.v3"
    for key in VALUES:
        del old["jobs"][0][key]
    old_label, _ = extractor.extract_v35.postprocess(json.dumps(old), item)
    assert {k: v for k, v in label["jobs"][0].items() if k not in VALUES} == old_label["jobs"][0]
    messages = extractor.build_messages(item, tmp_path)
    assert "posting-extract.v4" in messages[0]["content"]
    assert "미제공" in messages[0]["content"]


def test_multiple_long_addresses_fit_location_without_expanding_other_fields(extractor, tmp_path):
    raw, item = raw_input()
    addresses = [f"{n}사업장: 서울특별시 예시구 테스트로 {n}길 123 " + "가나다" * 30 for n in range(4)]
    location = "; ".join(addresses)
    assert 300 < len(location) < 1200
    refs = []
    for index, address in enumerate(addresses):
        ref = f"address_{index}"
        raw["evidence"].append({"id": ref, "source": "text", "quote": address})
        refs.append(ref)
    raw["jobs"][0]["location"] = fact(location, "known", refs)
    item["text"] += "\n근무지\n" + "\n".join(addresses)
    props = extractor.MODEL_SCHEMA["properties"]["jobs"]["items"]["properties"]
    location_pattern = props["location"]["anyOf"][0]["properties"]["value"]["pattern"]
    normal_pattern = props["name"]["anyOf"][0]["properties"]["value"]["pattern"]
    assert re.fullmatch(location_pattern, location)
    assert not re.fullmatch(normal_pattern, location)
    assert not re.fullmatch(location_pattern, "주소\n주소")
    label, _ = extractor.postprocess(json.dumps(raw, ensure_ascii=False), item)
    assert label["jobs"][0]["location"]["value"] == location
    message = extractor.build_messages(item, tmp_path)
    assert all(address in message[1]["content"][0]["text"] for address in addresses)


@pytest.mark.parametrize("mutation", ["missing_field", "extra_field", "duplicate_ref", "empty_value", "duplicate_key"])
def test_producer_rejects_broken_raw_contract(extractor, mutation):
    raw, item = raw_input()
    role = raw["jobs"][0]
    if mutation == "missing_field":
        del role["salary"]
    elif mutation == "extra_field":
        role["guessed"] = "없음"
    elif mutation == "duplicate_ref":
        role["salary"]["evidence_ids"] *= 2
    elif mutation == "empty_value":
        role["salary"]["value"] = " "
    text = json.dumps(raw)
    if mutation == "duplicate_key":
        text = text.replace('"schema_version":', '"schema_version": "wrong", "schema_version":', 1)
    with pytest.raises(ValueError):
        extractor.postprocess(text, item)


def test_new_values_must_survive_quote_repair_and_missing_evidence(extractor):
    raw, item = raw_input()
    raw["jobs"][0]["salary"]["value"] = "연봉 9억원"
    raw["evidence"][-1]["quote"] = "본문에 존재하지 않는 담당업무"
    label, stats = extractor.postprocess(json.dumps(raw), item)
    assert label["jobs"][0]["salary"]["state"] == "unknown"
    assert label["jobs"][0]["duties"][0]["state"] == "unknown"
    assert stats["work_conditions_downgraded"] == 2
    assert stats["downgraded"] == 2


@pytest.mark.parametrize("postprocess_version", ["v4.4", "v4.5"])
def test_sql_roundtrip_central_read_and_table_projection(tmp_path, monkeypatch, extractor, postprocess_version):
    raw, item = raw_input()
    label, _ = extractor.postprocess(json.dumps(raw), item)
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "test", "one", "합성 공고", "합성 기업", "https://example.com/job/1")
    con.commit()
    labels, manifest = tmp_path / "labels.jsonl", tmp_path / "manifest.jsonl"
    labels.write_text(json.dumps({"id": 1, "status": "ok", "model": "synthetic-only", "label": label,
                                 "prompt_version": extractor.PROMPT_VERSION,
                                 "postprocess_version": postprocess_version}), encoding="utf-8")
    manifest.write_text(json.dumps({"id": 1, "source": "test", "mode": "text", "text": item["text"],
                                   "meta": {"url": "https://example.com/job/1"}}), encoding="utf-8")
    assert analysis.import_file(con, labels, manifest, "synthetic-v4")["ok"] == 1
    got = analysis.read(con, [1])[1]
    assert got["label"] == label and got["postprocessVersion"] == postprocess_version
    cursor = con.execute("SELECT * FROM posting_analysis")
    row = dict(zip((column[0] for column in cursor.description), cursor.fetchone(), strict=True))
    con.close()
    stamp = datetime(2026, 10, 30)
    row.update(source="test", source_id="one", url="https://example.com/job/1", posting_synced_at=stamp,
               analysis_synced_at=stamp, label_too_large=False)
    monkeypatch.setattr(central_analysis, "_fetch", lambda keys: ([row], stamp))
    job, _ = extended()
    stored = central_analysis.read([job])[1]
    assert stored["postprocessVersion"] == postprocess_version
    result = project(job, stored)
    for source, key in KEYS.items():
        assert field(result, key)["values"][0]["text"] == VALUES[source]
        assert field(result, key)["status"] == "known"
    assert result["blocks"] == [] and result["images"] == []


def test_new_fields_preserve_per_role_absence_conflict_and_negation():
    job, result = extended()
    other = copy.deepcopy(result["label"]["jobs"][0])
    other.update(salary=fact(state="not_stated"), insurance=[fact(state="unknown")],
                 severance=fact(state="conflicting", refs=["e_severance", "e_salary"]),
                 benefits=[fact(state="not_applicable", refs=["e_benefits"])])
    result["label"]["jobs"].append(other)
    output = project(job, result)
    assert len(field(output, "salary")["values"]) == 1
    assert field(output, "salary")["states"][1]["status"] == "not_stated"
    assert field(output, "insurance")["states"][1]["status"] == "unknown"
    assert field(output, "severance")["status"] == "conflicting"
    assert field(output, "benefits")["values"][0]["text"] == VALUES["benefits"]
    assert field(output, "benefits")["states"][1]["status"] == "not_applicable"


@pytest.mark.parametrize("mutation", ["value", "current_text", "image"])
def test_table_refuses_unsupported_new_values(mutation):
    job, result = extended()
    if mutation == "value":
        result["label"]["jobs"][0]["salary"]["value"] = "연봉 9억원"
    elif mutation == "current_text":
        job["html"] = job["html"].replace(VALUES["salary"], "급여 미정")
    else:
        result["label"]["evidence"][1].update(kind="image", start=None, end=None, document_id=None, verified=False)
    assert field(project(job, result), "salary")["values"] == []


def test_v3_does_not_accept_silently_added_v4_fields():
    _, result = extended()
    result["label"]["schema_version"] = "posting-extract.v3"
    with pytest.raises(InvalidOutput):
        validate_label(result["label"])


@pytest.mark.parametrize("tampered", [False, True])
def test_intake_audits_v4_and_checks_new_fields(case, tampered):
    raw = json.loads(case[0]["raw"])
    for label in (raw, case[0]["label"]):
        label["schema_version"] = "posting-extract.v4"
        for role in label["jobs"]:
            role.update({key: fact(state="not_stated") for key in WORK_SCALARS})
            role.update({key: [fact(state="not_stated")] for key in WORK_LISTS})
    case[1]["expected_artifact"]["schema_version"] = "posting-extract.v4"
    case[0]["raw"] = json.dumps(raw)
    if tampered:
        case[0]["label"]["jobs"][0]["salary"]["state"] = "unknown"
    refresh(case)
    result = adapt_v3(*case, now=NOW)
    if tampered:
        assert not result["candidate_valid"]
    else:
        assert result["candidate_valid"]
        assert result["audit"]["record"]["label"]["jobs"][0]["salary"]["state"] == "not_stated"


def test_intake_rejects_schema_artifact_mismatch(case):
    case[1]["expected_artifact"]["schema_version"] = "posting-extract.v4"
    refresh(case)
    result = adapt_v3(*case, now=NOW)
    assert result["outcome"] == "failed"
    assert any(issue["path"] == "schema_version.artifact_mismatch" for issue in result["issues"])


def test_unbound_review_rejects_schema_artifact_mismatch(tmp_path, case):
    from test_unbound_review import inspect, unbound

    case[1]["expected_artifact"]["schema_version"] = "posting-extract.v4"
    refresh(case)
    root, *_ = unbound(tmp_path, case)
    result = inspect(root)["rows"][0]
    assert result["outcome"] == "failed"
    assert any(issue["path"] == "schema_version.artifact_mismatch" for issue in result["issues"])


def test_intake_rejects_semantic_error_despite_matching_raw_and_receipt(case, extractor):
    record, request, _ = case
    raw = json.loads(record["raw"])
    doc = request["snapshot"]["documents"][0]
    doc["text"] += "\n퇴직금"
    for label in (raw, record["label"]):
        label["schema_version"] = "posting-extract.v4"
        for role in label["jobs"]:
            role.update({key: fact(state="not_stated") for key in WORK_SCALARS})
            role.update({key: [fact(state="not_stated")] for key in WORK_LISTS})
            role["insurance"] = [fact("퇴직금", state="known", refs=["retire"])]
    raw["evidence"].append({"id": "retire", "source": "text", "quote": "퇴직금"})
    record["label"]["evidence"].append({"id": "retire", "kind": "text", "quote": "퇴직금",
                                        "document_id": doc["document_id"], "start": len(doc["text"]) - 3,
                                        "end": len(doc["text"]), "verified": True})
    record.update(raw=json.dumps(raw), prompt_version=extractor.PROMPT_VERSION)
    request["expected_artifact"].update(schema_version="posting-extract.v4", prompt_version=extractor.PROMPT_VERSION)
    refresh(case)
    result = adapt_v3(*case, now=NOW)
    assert not result["candidate_valid"]
    assert any(i["code"] == "SEMANTIC_VALIDATION_FAILED" and "classification.retirement" in i["path"]
               for i in result["issues"])
