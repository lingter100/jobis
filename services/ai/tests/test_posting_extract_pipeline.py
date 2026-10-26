"""실제 공고 성능과 구분되는 CPU 회귀 시험. GPU·네트워크를 사용하지 않는다."""

import copy
import json
import sqlite3
from pathlib import Path

import pytest
from PIL import Image

from modeling.posting_extract.contract import Extraction, fingerprint, validate_label
from modeling.posting_extract.dataset import build_dataset, cap_families, connected_groups, split_items, tile_image
from modeling.posting_extract.teacher import (
    build_messages,
    exclusive_writer,
    execute_local,
    generate_labels,
    load_manifest,
    pending,
    read_records,
    request_key,
)


def unknown():
    return {"value": None, "state": "unknown", "evidence_ids": []}


def item(number=1, company=None, family="rallit", text=None):
    text = text or f"예시 회사 {number}의 백엔드 개발자 모집. 지원 동기를 적어 주세요."
    return {
        "id": number,
        "org": company or f"회사{number}",
        "family": family,
        "mode": "text",
        "text": text,
        "documents": [{"id": "body", "text": text}],
        "images": [],
        "scope": "posting",
        "coverage": "complete",
        "blocked_reasons": [],
        "input_sha256": fingerprint(text),
        "rights": {"evaluate": "allowed"},
        "is_it": True,
    }


def label():
    date = {"raw": unknown(), "precision": "unknown", "timezone": unknown()}
    return {
        "schema_version": "posting-extract.v2",
        "title": unknown(),
        "company_name": unknown(),
        "company_type": unknown(),
        "jobs": [],
        "start": copy.deepcopy(date),
        "end": date,
        "application_url": unknown(),
        "questions": {"status": "partial", "scope": "posting", "items": []},
        "evidence": [],
        "issues": ["지원 폼은 읽지 않음"],
    }


def response(value=None, finish="stop"):
    if value is None:
        value = label()
        value["jobs"] = [{
            "name": {"value": "백엔드 개발자", "state": "known", "evidence_ids": ["e1"]},
            **{key: unknown() for key in ("career_level", "employment_type", "location", "headcount")},
            "requirements": [], "preferred": [],
        }]
        value["evidence"] = [{"id": "e1", "kind": "text", "document_id": "body", "start": 9,
                              "end": 16, "quote": "백엔드 개발자", "box": None}]
    return {"raw": json.dumps(value, ensure_ascii=False), "finish_reason": finish}


def test_company_and_transitive_template_duplicates_do_not_cross_splits():
    rows = [item(1, "회사 A"), item(2, "회사A"), item(3), item(4), item(5), item(6)]
    rows[1]["template_group"] = rows[2]["template_group"] = "reviewed-template"
    groups = connected_groups(rows)
    assert any({1, 2, 3} <= {r["id"] for r in group} for group in groups.values())
    splits, _ = split_items(rows, [], n_eval=1, n_holdout=0, n_dev=1, n_train=4, n_pilot=1)
    owners = {}
    for name in ("eval", "dev", "train"):
        for row in splits[name]:
            assert owners.setdefault(row["group"], name) == name


def test_empty_company_does_not_join_unrelated_postings():
    rows = [item(1), item(2)]
    for row in rows:
        row["org"] = ""
    assert len(connected_groups(rows)) == 2


def test_content_and_image_duplicates_join_even_with_different_companies():
    rows = [item(1, text="같은 원문"), item(2, text="같은 원문"), item(3)]
    rows[1]["image_sha256"] = rows[2]["image_sha256"] = "same-image-hash"
    assert len(connected_groups(rows)) == 1


def test_cap_uses_actual_denominator_and_does_not_pad_data():
    rows = [item(i, family="work24") for i in range(1600)]
    rows += [item(i + 1600, family="a" if i % 2 else "b") for i in range(1260)]
    capped = cap_families(rows)
    assert len(capped) == 2100
    assert sum(i["family"] == "work24" for i in capped) / len(capped) == 0.4
    assert cap_families([item(1)]) == []


def test_holdout_family_and_pilot_subset_are_real():
    rows = [item(i, family=("held" if i < 8 else ["a", "b", "c"][i % 3])) for i in range(40)]
    splits, _ = split_items(rows, {"held"}, n_eval=6, n_holdout=3, n_dev=5, n_train=20, n_pilot=2)
    assert sum(i["family"] == "held" for i in splits["eval"]) == 3
    assert not any(i["family"] == "held" for i in splits["dev"] + splits["train"])
    assert {i["id"] for i in splits["pilot"]} <= {i["id"] for i in splits["dev"]}


def test_partial_or_changed_prompt_is_not_treated_as_completed(tmp_path):
    row, config = item(), {"model": "test", "revision": "one"}
    key = request_key(row, config, "manifest-one")
    records = [{"request_key": key, "status": "failed"}, {"id": 1, "label": label()}]
    assert pending([row], config, "manifest-one", records) == [row]
    records.append({"request_key": key, "status": "candidate_validated"})
    assert pending([row], config, "manifest-one", records) == []
    assert pending([row], {**config, "revision": "two"}, "manifest-one", records) == [row]
    assert pending([row], config, "manifest-two", records) == [row]


def test_partial_tail_recovery_preserves_original_and_valid_prefix(tmp_path):
    path = tmp_path / "labels.jsonl"
    original = b'{"status":"ok"}\n{"id":'
    path.write_bytes(original)
    with pytest.raises(ValueError, match="partial_tail"):
        read_records(path)
    assert read_records(path, repair_tail=True) == [{"status": "ok"}]
    assert next(tmp_path.glob("*.partial-*")).read_bytes() == original
    assert path.read_bytes() == b'{"status":"ok"}\n'


def test_middle_corruption_never_silently_skips_a_record(tmp_path):
    path = tmp_path / "labels.jsonl"
    original = b'{bad}\n{"id":2}\n'
    path.write_bytes(original)
    with pytest.raises(ValueError, match="corrupt_record"):
        read_records(path, repair_tail=True)
    assert path.read_bytes() == original


def test_valid_json_at_length_limit_is_failure_and_retried(tmp_path):
    path = tmp_path / "labels.jsonl"
    generate_labels([item()], {}, "manifest", path, lambda _: response(finish="length"))
    first = read_records(path)[0]
    assert first["status"] == "failed" and first["raw"] and first["label"] is None
    generate_labels([item()], {}, "manifest", path, lambda _: response())
    second = read_records(path)[1]
    assert second["status"] == "candidate_validated"
    assert second["human_review"] == "pending" and not second["training_eligible"]
    assert generate_labels([item()], {}, "manifest", path, lambda _: pytest.fail("already completed")) == 0


def test_no_newline_and_second_writer(tmp_path):
    path = tmp_path / "labels.jsonl"
    path.write_text('{"id":999}', encoding="utf-8")
    generate_labels([item()], {}, "manifest", path, lambda _: response())
    assert len(read_records(path)) == 2
    with exclusive_writer(path), pytest.raises(FileExistsError):
        generate_labels([item()], {}, "manifest", path, lambda _: response())


def test_coverage_changes_model_input_and_blocked_input_never_calls_model(tmp_path):
    row = item()
    before = build_messages(row)
    row["coverage"] = "partial"
    row["blocked_reasons"] = ["text_overflow_requires_sections"]
    assert before != build_messages(row)
    path = tmp_path / "labels.jsonl"
    generate_labels([row], {}, "manifest", path, lambda _: pytest.fail("blocked input sent to model"))
    assert read_records(path)[0]["status"] == "failed"


@pytest.mark.parametrize("scope,coverage", [("posting", "complete"), ("public_application_form", "partial")])
def test_cannot_infer_no_questions_from_posting_or_unread_form(scope, coverage):
    row, value = item(), label()
    row.update(scope=scope, coverage=coverage)
    value["questions"].update(scope=scope, status="none_confirmed")
    with pytest.raises(ValueError):
        validate_label(json.dumps(value), row, "stop")


def test_exact_unicode_evidence_and_unknown_references():
    row, value = item(text="😀한국 회사"), label()
    value["company_name"] = {"value": "한국 회사", "state": "known", "evidence_ids": ["e1"]}
    value["evidence"] = [
        {"id": "e1", "kind": "text", "document_id": "body", "start": 1, "end": 6, "quote": "한국 회사", "box": None}
    ]
    assert validate_label(json.dumps(value), row, "stop")["company_name"]["value"] == "한국 회사"
    value["evidence"][0]["start"] = 2
    with pytest.raises(ValueError, match="invalid_text_evidence"):
        validate_label(json.dumps(value), row, "stop")
    value["evidence"] = []
    with pytest.raises(ValueError, match="unknown_evidence_id"):
        validate_label(json.dumps(value), row, "stop")


def test_old_schema_and_career_employment_mix_rejected():
    with pytest.raises(ValueError):
        Extraction.model_validate({"title": "legacy", "unreadable": False})
    value = label()
    value["jobs"] = [
        {
            "name": unknown(),
            "career_level": {"value": "계약직", "state": "known", "evidence_ids": ["e"]},
            "employment_type": unknown(),
            "location": unknown(),
            "headcount": unknown(),
            "requirements": [],
            "preferred": [],
        }
    ]
    with pytest.raises(ValueError):
        Extraction.model_validate(value)


def test_image_overflow_is_not_prefix_success_and_tail_is_covered(tmp_path):
    source = tmp_path / "source.jpg"
    Image.new("RGB", (20, 21000)).save(source)
    tiles, issue = tile_image(source, tmp_path, 1)
    assert not tiles and issue == "image_overflow_requires_sections"
    Image.new("RGB", (20, 2601)).save(source)
    tiles, issue = tile_image(source, tmp_path, 2)
    assert issue is None
    assert max(t["source_y"] + t["height"] for t in tiles) == 2601


def create_db(path):
    with sqlite3.connect(path) as con:
        con.executescript("""
            CREATE TABLE postings(id INTEGER, source TEXT, title TEXT, org TEXT, url TEXT,
                                  posted_date TEXT, due_date TEXT);
            CREATE TABLE posting_details(posting_id INTEGER, status TEXT, html TEXT);
            CREATE TABLE posting_groups(posting_id INTEGER, group_id INTEGER);
            CREATE TABLE posting_questions(posting_id INTEGER, questions TEXT);
        """)
        for i in range(20):
            con.execute(
                "INSERT INTO postings VALUES(?,?,?,?,?,?,?)",
                (i, ["a", "b", "c"][i % 3], "백엔드 개발", f"기업{i}", "https://example.test", None, None),
            )
            con.execute("INSERT INTO posting_details VALUES(?,?,?)", (i, "ok", f"공고{i}. " + "내용. " * 100))


def test_build_is_read_only_immutable_and_counts_are_not_gold(tmp_path):
    create_db(tmp_path / "jobs.db")
    original = (tmp_path / "jobs.db").read_bytes()
    out = tmp_path / "v2"
    report = build_dataset(tmp_path, out, n_eval=4, n_holdout=1, n_dev=3, n_pilot=2, n_train=10)
    assert (tmp_path / "jobs.db").read_bytes() == original
    assert report["gold_count"] == 0 and report["shortfalls"]["heldout"] == 1
    assert report["split_reports"]["pilot"]["blocked"]["input_coverage_unreviewed"] == 2
    with pytest.raises(FileExistsError):
        build_dataset(tmp_path, out)
    rows, _ = load_manifest(out, "pilot")
    assert len(rows) == 2
    (out / "manifest_pilot.jsonl").write_text("", encoding="utf-8")
    with pytest.raises(ValueError, match="manifest_changed"):
        load_manifest(out, "pilot")


def test_execution_refuses_external_provider_before_loading_GPU(tmp_path):
    with pytest.raises(ValueError, match="only_local"):
        execute_local(tmp_path, "pilot", {"provider": "hosted"}, tmp_path / "out")


def test_teacher_eval_route_is_blocked_before_any_engine_or_model_access(tmp_path):
    with pytest.raises(ValueError, match="teacher labeling eval is disabled"):
        execute_local(tmp_path, "eval", {"provider": "local_vllm"}, tmp_path / "out")


def test_incomplete_input_cannot_turn_missing_fields_into_not_stated():
    row, value = item(), label()
    row["coverage"] = "partial"
    value["company_name"]["state"] = "not_stated"
    with pytest.raises(ValueError, match="unread_is_not_not_stated"):
        validate_label(json.dumps(value), row, "stop")


def test_question_constraints_are_separate_and_strict():
    value = label()
    question = {
        "item_ref": "q1",
        **{
            key: unknown()
            for key in (
                "order",
                "text",
                "required",
                "min_length",
                "max_length",
                "length_unit",
                "count_spaces",
                "applies_to",
            )
        },
    }
    value["questions"]["items"] = [question]
    question["min_length"] = {"value": 500, "state": "known", "evidence_ids": ["e"]}
    question["max_length"] = {"value": 100, "state": "known", "evidence_ids": ["e"]}
    with pytest.raises(ValueError, match="최소 길이"):
        Extraction.model_validate(value)
    question["min_length"] = unknown()
    question["required"] = {"value": "true", "state": "known", "evidence_ids": ["e"]}
    with pytest.raises(ValueError):
        Extraction.model_validate(value)


def test_changed_tile_never_reaches_model(tmp_path):
    row = item()
    path = tmp_path / "tile.png"
    path.write_bytes(b"changed")
    row["images"] = [{"path": str(path), "sha256": "old"}]
    output = tmp_path / "labels.jsonl"
    generate_labels([row], {}, "manifest", output, lambda _: pytest.fail("changed tile sent to model"))
    assert "image_changed" in read_records(output)[0]["error"]


def test_merged_collector_preserves_empty_exception_fix():
    from collector.details import _first_line

    assert _first_line(TimeoutError()) == "TimeoutError"
    assert _first_line(RuntimeError("first\nsecond")) == "first"
    assert len(_first_line(RuntimeError("x" * 300))) == 200


def test_import_and_dry_tools_do_not_import_GPU_packages():
    import subprocess
    import sys

    code = "import sys; import modeling.posting_extract.__main__; assert 'vllm' not in sys.modules"
    subprocess.run([sys.executable, "-c", code], check=True, cwd=Path(__file__).parents[1])
