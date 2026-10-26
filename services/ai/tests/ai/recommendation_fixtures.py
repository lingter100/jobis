"""직접 만든 추천 계약 시험 자료. 실제 공고·프로필·검색 순위·정답이 아니다."""

from copy import deepcopy
from datetime import datetime

NOW = datetime.fromisoformat("2026-10-23T14:00:00+09:00")


def unknown_time():
    return {"state": "unknown", "value": None, "precision": None, "evidence_refs": [], "semantic_verified": False}


def candidate(name="candidate-a", rank=1):
    return {
        "candidate_id": name,
        "posting_ref": "posting-" + name,
        "position_ref": "position-a",
        "snapshot_id": "snapshot-a",
        "current_snapshot_id": "snapshot-a",
        "input_sha256": "a" * 64,
        "current_input_sha256": "a" * 64,
        "visibility": "public",
        "publication_state": "approved",
        "availability": "open",
        "source_rank": rank,
        "evidence_refs": ["location-evidence", "deadline-evidence", "opening-evidence"],
        "facts": {
            "location": {
                "state": "known",
                "values": ["서울"],
                "complete": True,
                "semantic_verified": True,
                "evidence_refs": ["location-evidence"],
            }
        },
        "opens_at": unknown_time(),
        "closes_at": {
            "state": "known",
            "value": "2026-10-30T18:00:00+09:00",
            "precision": "instant",
            "semantic_verified": True,
            "evidence_refs": ["deadline-evidence"],
        },
    }


def request(*candidates):
    return {
        "contract_version": "recommendation-cpu.v1",
        "profile": {
            "owner_id": "synthetic-user-a",
            "profile_id": "synthetic-profile-a",
            "revision": "revision-1",
            "conditions": [{"condition_id": "location-choice", "field": "location", "allowed_values": ["서울"]}],
        },
        "retrieval_method": "bm25",
        "candidates": deepcopy(list(candidates) if candidates else [candidate()]),
        "limit": 10,
    }


def context():
    return {
        "principal_id": "synthetic-user-a",
        "profile_id": "synthetic-profile-a",
        "current_profile_revision": "revision-1",
    }
