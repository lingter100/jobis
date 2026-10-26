import copy
import json
import subprocess
import sys
from datetime import datetime

import pytest

from app.ai.recommendation import recommend
from tests.ai.recommendation_fixtures import NOW, candidate, context, request, unknown_time


def run(data, ctx=None, now=NOW):
    return recommend(data, context() if ctx is None else ctx, now=now)


def codes(row):
    return {r["code"] for r in row["reasons"]}


def test_condition_match_is_not_qualification_probability_or_draft_readiness():
    result = run(request())
    row = result["items"][0]
    assert result["status"] == "ok"
    assert row["status"] == "matches_requested_conditions"
    assert row["eligibility"] == "not_assessed" and row["draft_ready"] is False
    assert row["condition_checks"][0] == {
        "condition_id": "location-choice",
        "field": "location",
        "state": "matched",
        "code": "CONDITION_MATCHED",
        "evidence_refs": ["location-evidence"],
    }
    assert "score" not in row and "probability" not in row


@pytest.mark.parametrize(
    "key,value,code",
    [
        ("principal_id", "different-user", "PROFILE_ACCESS_DENIED"),
        ("profile_id", "different-profile", "PROFILE_ACCESS_DENIED"),
        ("current_profile_revision", "revision-2", "PROFILE_REVISION_CHANGED"),
    ],
)
def test_profile_guard_precedes_candidate_processing(key, value, code):
    data, ctx = request(), context()
    ctx[key] = value
    data["candidates"] = "invalid secret candidate content"
    result = run(data, ctx)
    assert result["code"] == code
    assert result["items"] == result["excluded"] == []
    assert "secret" not in json.dumps(result)


@pytest.mark.parametrize(
    "field,value,code",
    [
        ("visibility", "private", "NOT_PUBLIC"),
        ("publication_state", "pending", "NOT_APPROVED"),
        ("publication_state", "withdrawn", "NOT_APPROVED"),
        ("current_snapshot_id", "new-snapshot", "STALE_INPUT"),
        ("current_input_sha256", "b" * 64, "STALE_INPUT"),
        ("availability", "closed", "CLOSED"),
    ],
)
def test_unsafe_or_old_candidates_are_excluded(field, value, code):
    data = request()
    data["candidates"][0][field] = value
    result = run(data)
    assert result["status"] == "empty" and result["items"] == []
    assert code in codes(result["excluded"][0])


def test_filtering_happens_before_limit_and_existing_rank_is_preserved():
    first, second, third, fourth = [candidate(str(i), i) for i in range(1, 5)]
    first["availability"] = "closed"
    second["facts"]["location"]["values"] = ["부산"]
    third["facts"]["location"]["semantic_verified"] = False
    data = request(fourth, third, first, second)
    data["limit"] = 1
    result = run(data)
    assert [c["candidate_id"] for c in result["items"]] == ["3"]
    assert result["items"][0]["status"] == "needs_confirmation"
    assert result["counts"] == {
        "supplied": 4,
        "excluded": 2,
        "eligible_in_supplied_candidates": 2,
        "returned": 1,
    }
    assert "REQUIRED_CONDITION_MISMATCH" in codes(result["excluded"][1])


@pytest.mark.parametrize("state", ["unknown", "not_stated", "conflicting"])
def test_unknown_is_neither_match_nor_rejection(state):
    data = request()
    data["candidates"][0]["facts"]["location"].update(
        state=state,
        values=None,
        semantic_verified=False,
        complete=False,
    )
    row = run(data)["items"][0]
    assert row["status"] == "needs_confirmation"
    assert row["condition_checks"][0]["state"] == "unknown"


def test_missing_fact_and_unverified_image_cannot_be_promoted():
    data = request()
    data["candidates"][0]["facts"] = {}
    assert run(data)["items"][0]["status"] == "needs_confirmation"
    data = request()
    data["candidates"][0]["facts"]["location"]["semantic_verified"] = False
    check = run(data)["items"][0]["condition_checks"][0]
    assert check["state"] == "unknown" and check["evidence_refs"] == []


def test_partial_list_cannot_prove_mismatch_but_observed_match_is_preserved():
    data = request()
    fact = data["candidates"][0]["facts"]["location"]
    fact.update(complete=False, values=["부산"])
    assert run(data)["items"][0]["status"] == "needs_confirmation"
    fact["values"].append("서울")
    assert run(data)["items"][0]["condition_checks"][0]["state"] == "matched"


def test_exact_codes_only_without_invented_region_or_skill_inference():
    data = request()
    data["candidates"][0]["facts"]["location"]["values"] = ["수도권"]
    assert run(data)["status"] == "empty"
    data["profile"]["conditions"][0]["allowed_values"].append("수도권")
    assert run(data)["items"][0]["status"] == "matches_requested_conditions"


def test_multiple_positions_are_independent_and_all_conditions_are_required():
    one, two = candidate("one", 1), candidate("two", 2)
    two.update(posting_ref=one["posting_ref"], position_ref="position-b")
    one["facts"]["location"]["values"] = ["부산"]
    data = request(one, two)
    data["profile"]["conditions"].append(
        {
            "condition_id": "employment-choice",
            "field": "employment_type",
            "allowed_values": ["정규직"],
        }
    )
    result = run(data)
    assert [r["candidate_id"] for r in result["items"]] == ["two"]
    assert result["items"][0]["status"] == "needs_confirmation"


@pytest.mark.parametrize("deadline", ["2026-10-23T14:00:00+09:00", "2026-10-23T05:00:00Z", "2026-10-22T23:00:00Z"])
def test_deadline_boundary_and_timezone_are_respected(deadline):
    data = request()
    data["candidates"][0]["closes_at"]["value"] = deadline
    assert "DEADLINE_PASSED" in codes(run(data)["excluded"][0])


@pytest.mark.parametrize("value", ["2026-10-22", "2026-10-23", "2026-10-30"])
def test_date_only_never_becomes_an_invented_deadline(value):
    data = request()
    data["candidates"][0]["closes_at"].update(value=value, precision="date")
    row = run(data)["items"][0]
    assert row["status"] == "needs_confirmation"
    assert "DEADLINE_UNCONFIRMED" in codes(row)


def test_unverified_deadline_does_not_exclude_and_unknown_availability_needs_confirmation():
    data = request()
    data["candidates"][0]["closes_at"].update(value="2020-01-01T00:00:00Z", semantic_verified=False)
    assert run(data)["items"][0]["status"] == "needs_confirmation"
    data = request()
    data["candidates"][0]["availability"] = "unknown"
    assert "AVAILABILITY_UNCONFIRMED" in codes(run(data)["items"][0])


def test_opening_and_inverted_schedule():
    data = request()
    opening = copy.deepcopy(data["candidates"][0]["closes_at"])
    opening.update(value="2026-10-24T00:00:00Z", evidence_refs=["opening-evidence"])
    data["candidates"][0]["opens_at"] = opening
    assert "NOT_OPEN_YET" in codes(run(data)["excluded"][0])
    opening["value"] = "2026-11-01T00:00:00Z"
    assert "SCHEDULE_CONFLICT" in codes(run(data)["excluded"][0])
    data["candidates"][0]["opens_at"] = dict(unknown_time(), state="conflicting")
    assert "OPENING_UNCONFIRMED" in codes(run(data)["items"][0])


def test_no_conditions_requires_profile_without_popular_or_example_fallback():
    data = request()
    data["profile"]["conditions"] = []
    result = run(data)
    assert result["status"] == "needs_profile" and result["items"] == []
    data = request()
    data["candidates"] = []
    assert run(data)["status"] == "empty"


@pytest.mark.parametrize(
    "mutate",
    [
        lambda d: d.update(contract_version="posting-extract.v3"),
        lambda d: d.update(limit=True),
        lambda d: d.update(limit=0),
        lambda d: d["profile"].update(raw_resume="private body"),
        lambda d: d["profile"]["conditions"][0].update(field="school"),
        lambda d: d["profile"]["conditions"].append(d["profile"]["conditions"][0]),
        lambda d: d["profile"]["conditions"][0].update(allowed_values=[]),
        lambda d: d["candidates"].append(d["candidates"][0]),
        lambda d: d["candidates"][0].update(source_rank=True),
        lambda d: d["candidates"][0]["facts"]["location"].update(evidence_refs=["foreign-evidence"]),
        lambda d: d["candidates"][0]["facts"]["location"].update(evidence_refs=[]),
        lambda d: d["candidates"][0]["facts"]["location"].update(values=None),
        lambda d: d["candidates"][0]["closes_at"].update(value="2026-10-23T18:00:00"),
        lambda d: d["candidates"][0]["closes_at"].update(value="2026-02-30", precision="date"),
        lambda d: d["candidates"][0]["closes_at"].update(value="2026-W43-5", precision="date"),
        lambda d: d.update(unexpected="x" * 2_000_001),
    ],
)
def test_invalid_input_fails_without_echoing_personal_values(mutate, capsys):
    data = request()
    mutate(data)
    result = run(data)
    assert result["status"] == "failed" and result["code"] == "INVALID_REQUEST"
    assert result["items"] == result["excluded"] == []
    assert "private body" not in json.dumps(result)
    assert capsys.readouterr() == ("", "")


def test_duplicate_rank_or_position_identity_is_not_silently_deduplicated():
    a, b = candidate("a", 1), candidate("b", 1)
    assert run(request(a, b))["status"] == "failed"
    b.update(source_rank=2, posting_ref=a["posting_ref"])
    assert run(request(a, b))["status"] == "failed"


def test_explicit_clock_and_immutable_repeatable_inputs():
    data, ctx = request(), context()
    before = copy.deepcopy((data, ctx))
    one, two = run(data, ctx), run(data, ctx)
    assert one == two and (data, ctx) == before
    assert run(data, now=datetime(2026, 10, 23))["status"] == "failed"


def test_core_runs_without_network_model_index_or_database_imports():
    script = """
import builtins, socket
original = builtins.__import__
def blocked_import(name, *args, **kwargs):
    if name.split('.')[0] in {'torch', 'vllm', 'transformers', 'fastembed', 'collector', 'httpx'} or name == 'app.semantic':
        raise AssertionError(name)
    return original(name, *args, **kwargs)
def no_network(*args, **kwargs):
    raise AssertionError('network')
builtins.__import__ = blocked_import
socket.create_connection = no_network
from app.ai.recommendation import recommend
from tests.ai.recommendation_fixtures import NOW, context, request
assert recommend(request(), context(), now=NOW)['status'] == 'ok'
"""
    subprocess.run([sys.executable, "-c", script], check=True, capture_output=True, text=True)


def test_existing_bm25_ranks_can_be_consumed_without_index_or_model_changes(monkeypatch):
    """실제 BM25 구현 + 메모리 DB의 합성 공고. 중앙 ID 연결/사람 관련도 평가가 아니다."""
    import sqlite3

    from app.semantic import Index

    def no_embedding(*args):
        raise AssertionError("모델 실행 금지")

    monkeypatch.setattr("app.semantic.embed", no_embedding)
    items = [
        {
            "id": str(i),
            "companyName": "합성회사",
            "companyType": "중소기업",
            "positions": [{"rowId": i, "name": title, "category": "IT", "employmentType": "정규직"}],
        }
        for i, title in enumerate(["Java 서버 개발", "Java 백엔드 개발", "회계 담당"], 1)
    ]
    with sqlite3.connect(":memory:") as con:
        index = Index(con, items)
        ranked = index.rank_positions("Java", mode="bm25")
        assert len(ranked) == 2
        # 이 대응은 합성 fixture의 로컬 키다. 중앙 서비스 ID 매핑을 구현한 것이 아니다.
        candidates = [candidate(index.owner[i]["id"], rank) for rank, i in enumerate(ranked, 1)]
        candidates[0]["availability"] = "closed"
        data = request(*candidates)
        data["limit"] = 1
        result = run(data)
        assert result["retrieval_method"] == "bm25"
        assert [r["candidate_id"] for r in result["items"]] == [candidates[1]["candidate_id"]]
