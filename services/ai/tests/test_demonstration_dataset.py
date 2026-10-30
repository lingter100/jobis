import copy
import json
import zipfile

import pytest

from modeling.question_navigation.contract import digest
from modeling.question_navigation.demonstration_dataset import (
    REVIEW_CHECKS,
    VERSION,
    build_dataset,
    episode_rows,
    file_hash,
)


def sample():
    calls = {}

    def call(key, method, start, params, result=None):
        calls[key] = {
            "before": {"type": "before", "callId": key, "method": method, "startTime": start, "params": params},
            "after": {"type": "after", "callId": key, "endTime": start + 1, "result": {"value": result}},
        }

    call("fill", "fill", 1, {"selector": "#answer", "value": "PRIVATE_CANARY_ANSWER"})
    call("input", "inputValue", 3, {"selector": "#answer"}, "PRIVATE_CANARY_ANSWER")
    call("save", "click", 5, {"selector": "#draft"})
    call("reload", "reload", 7, {})
    call("read", "inputValue", 9, {"selector": "#answer"}, "PRIVATE_CANARY_ANSWER")
    obs = {
        "text": "지원동기 (선택, 최대 1000자)",
        "elements": [
            {"id": "q1", "role": "textbox", "label": "지원동기", "selector_sha256": digest("#answer")},
            {"id": "save", "role": "button", "label": "임시저장", "selector_sha256": digest("#draft")},
        ],
        "reference_keys": ["answers.q1"],
    }
    episode = {
        "schema_version": VERSION,
        "episode_id": "example-01",
        "site_family": "synthetic-form",
        "group_id": "synthetic-posting-01",
        "teacher": "codex",
        "environment": "synthetic",
        "trace_sha256": "a" * 64,
        "steps": [
            {
                "id": "s1",
                "call_id": "fill",
                "observation": obs,
                "action": {"kind": "fill", "element_id": "q1", "value_ref": "answers.q1"},
                "verification": {"status": "verified", "read_call_id": "input"},
            },
            {
                "id": "s2",
                "call_id": "save",
                "observation": copy.deepcopy(obs),
                "action": {"kind": "save_draft", "element_id": "save"},
                "verification": {
                    "status": "verified",
                    "reload_call_id": "reload",
                    "fields": [{"fill_call_id": "fill", "read_call_id": "read"}],
                },
            },
        ],
    }
    return episode, calls


def reviewed(episode):
    return {"episode_sha256": digest(episode), "reviewer_kind": "agent", **dict.fromkeys(REVIEW_CHECKS, True)}


def test_export_uses_references_without_raw_values_or_trace_selectors():
    episode, calls = sample()
    rows = episode_rows(episode, reviewed(episode), calls, "a" * 64, "train")
    encoded = json.dumps(rows)
    assert len(rows) == 2
    assert "PRIVATE_CANARY_ANSWER" not in encoded and "#answer" not in encoded
    assert "answers.q1" in encoded and rows[0]["reviewer_kind"] == "agent"


@pytest.mark.parametrize(
    "fault,expected",
    [
        ("stale_review", "REVIEW_STALE"),
        ("trace_hash", "TRACE_HASH_MISMATCH"),
        ("failed_call", "TRACE_CALL_FAILED"),
        ("missing_after", "TRACE_CALL_INCOMPLETE"),
        ("wrong_field", "REREAD_FIELD_MISMATCH"),
        ("wrong_value", "REREAD_VALUE_MISMATCH"),
        ("no_reload", "TRACE_METHOD_MISMATCH"),
        ("early_reload", "TRACE_ORDER_INVALID"),
        ("final_submit", "FINAL_OR_CONSENT_BLOCKED"),
        ("selector_mismatch", "TRACE_SELECTOR_MISMATCH"),
        ("unverified", "STEP_NOT_VERIFIED"),
        ("pii", "SENSITIVE_TEXT_DETECTED"),
        ("unknown_ref", "VALUE_REFERENCE_UNAVAILABLE"),
        ("extra_raw_value", "ACTION_SCHEMA_INVALID"),
        ("review_incomplete", "REVIEW_INCOMPLETE"),
    ],
)
def test_rejects_unverified_unsafe_or_unbound_demonstrations(fault, expected):
    episode, calls = sample()
    if fault == "trace_hash":
        episode["trace_sha256"] = "b" * 64
    elif fault == "failed_call":
        calls["save"]["after"]["error"] = {"message": "failed"}
    elif fault == "missing_after":
        del calls["save"]["after"]
    elif fault == "wrong_field":
        calls["read"]["before"]["params"]["selector"] = "#other"
    elif fault == "wrong_value":
        calls["read"]["after"]["result"]["value"] = "old value"
    elif fault == "no_reload":
        calls["reload"]["before"]["method"] = "innerText"
    elif fault == "early_reload":
        calls["reload"]["before"]["startTime"] = 0
    elif fault == "final_submit":
        episode["steps"][1]["observation"]["elements"][1]["label"] = "최종 제출"
    elif fault == "selector_mismatch":
        calls["save"]["before"]["params"]["selector"] = "#submit"
    elif fault == "unverified":
        episode["steps"][1]["verification"]["status"] = "unverified"
    elif fault == "pii":
        episode["steps"][0]["observation"]["text"] += " person@example.com"
    elif fault == "unknown_ref":
        episode["steps"][0]["action"]["value_ref"] = "answers.missing"
    elif fault == "extra_raw_value":
        episode["steps"][0]["action"]["value"] = "private"
    review = reviewed(episode)
    if fault == "stale_review":
        episode["steps"][0]["observation"]["text"] += "changed"
    if fault == "review_incomplete":
        review["personal_data_removed"] = False
    with pytest.raises(ValueError, match=expected):
        episode_rows(episode, review, calls, "a" * 64, "train")


def write_case(tmp_path, name, episode, calls):
    folder = tmp_path / name
    folder.mkdir()
    archive = folder / "trace.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("trace.trace", "\n".join(json.dumps(e) for c in calls.values() for e in c.values()))
    episode["trace_sha256"] = file_hash(archive)
    (folder / "episode.json").write_text(json.dumps(episode), encoding="utf-8")
    (folder / "review.json").write_text(json.dumps(reviewed(episode)), encoding="utf-8")
    return {"trace": str(archive), "episode": str(folder / "episode.json"), "review": str(folder / "review.json")}


def test_dataset_preserves_failures_blocks_duplicate_and_group_leakage(tmp_path):
    episode, calls = sample()
    first = write_case(tmp_path, "one", episode, calls)
    second_episode = copy.deepcopy(episode)
    second_episode.update(episode_id="other", site_family="other-platform")
    second_calls = copy.deepcopy(calls)
    second_calls["fill"]["before"]["params"]["value"] = "OTHER_PRIVATE_VALUE"
    second = write_case(tmp_path, "two", second_episode, second_calls)
    output = tmp_path / "dataset"
    report = build_dataset([first, first, second], {"synthetic-form": "train", "other-platform": "test"}, output)
    assert report["accepted_steps"] == 2
    assert report["cases"][1]["reason"] == "DUPLICATE_EPISODE"
    assert report["cases"][2]["reason"] == "GROUP_SPLIT_LEAKAGE"
    assert (output / "test.jsonl").read_text() == ""
    assert "PRIVATE_CANARY" not in (output / "train.jsonl").read_text()
    assert not list(output.rglob("*.trace")) and not list(output.rglob("*.zip"))
    assert not list(tmp_path.glob(".trace-review-*"))
    assert (tmp_path / "one/trace.zip").exists()
    with pytest.raises(FileExistsError):
        build_dataset([first], {"synthetic-form": "train"}, output)


def test_extraction_requires_original_trace_quote_and_cannot_add_questions():
    episode, calls = sample()
    question = {
        "text": "지원동기",
        "max_length": 1000,
        "length_unit": "character",
        "required": False,
        "evidence": "지원동기",
    }
    episode["steps"] = [
        {
            "id": "extract",
            "call_id": "source",
            "observation": episode["steps"][0]["observation"],
            "action": {"kind": "extract", "result": {"status": "observed", "questions": [question]}},
            "verification": {"status": "verified"},
        }
    ]
    calls["source"] = {
        "before": {"method": "innerText", "startTime": 0},
        "after": {"endTime": 1, "result": {"value": "지원동기 (선택, 최대 1000자)"}},
    }
    assert len(episode_rows(episode, reviewed(episode), calls, "a" * 64, "test")) == 1
    calls["source"]["after"]["result"]["value"] = "다른 양식"
    with pytest.raises(ValueError, match="QUESTION_NOT_GROUNDED"):
        episode_rows(episode, reviewed(episode), calls, "a" * 64, "test")


def test_corrupt_trace_is_quarantined_without_raw_content_in_report(tmp_path):
    episode, calls = sample()
    entry = write_case(tmp_path, "broken", episode, calls)
    (tmp_path / "broken/trace.zip").write_text("PRIVATE_BROKEN_ARCHIVE", encoding="utf-8")
    report = build_dataset([entry], {"synthetic-form": "dev"}, tmp_path / "out")
    assert report["accepted_steps"] == 0
    assert report["cases"][0]["status"] == "quarantined"
    assert "PRIVATE" not in json.dumps(report)


def test_login_reference_and_target_are_not_training_actions():
    episode, calls = sample()
    episode["steps"][0]["observation"]["reference_keys"] = ["profile.password"]
    with pytest.raises(ValueError, match="AUTH_REFERENCE_BLOCKED"):
        episode_rows(episode, reviewed(episode), calls, "a" * 64, "train")
    episode, calls = sample()
    episode["steps"][0]["observation"]["elements"][0]["label"] = "비밀번호"
    with pytest.raises(ValueError, match="AUTH_FIELD_BLOCKED"):
        episode_rows(episode, reviewed(episode), calls, "a" * 64, "train")
