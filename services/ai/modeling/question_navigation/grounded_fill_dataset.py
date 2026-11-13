"""실제 입력 행동을 사전 관찰·승인 자료·저장 재조회 결과에 연결한다."""

import argparse
import json
import tempfile
from pathlib import Path

from .contract import digest
from .demonstration_dataset import after, completed, episode_rows, file_hash, load_json, require, trace_calls
from .outcome_dataset import EvidenceStore, clean_payload, comparison, persistence_time, validate_case
from .trace_capture import private_destination, write_json
from .workflow_trace_index import finite_number, milliseconds

VERSION = "grounded-application-fill.v1"


def attach_trace_times(calls, folder):
    """원본 Trace 시계로 UTC 시각을 계산한다. 검수 파일이 제시한 시각은 사용하지 않는다."""
    for path in folder.rglob("*.trace"):
        events = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
        anchors = [event for event in events if event.get("type") == "context-options"]
        require(len(anchors) == 1, "TRACE_CLOCK_ANCHOR_REQUIRED")
        anchor = anchors[0]
        require(
            finite_number(anchor.get("wallTime")) and finite_number(anchor.get("monotonicTime")),
            "TRACE_CLOCK_ANCHOR_INVALID",
        )
        offset = anchor["wallTime"] - anchor["monotonicTime"]
        for event in events:
            if event.get("type") == "after":
                require(finite_number(event.get("endTime")), "TRACE_END_INVALID")
                calls[event["callId"]]["after"]["_wall_end_ms"] = offset + event["endTime"]


def grounded_rows(episode, review, calls, trace_sha256, split, manifest, cases, private_values):
    """결과 예제와 행동 예제 수는 분리한다. 업로드/선택/클릭 정답으로 확장하지 않는다."""
    require(review.get("manifest_sha256") == digest(manifest), "SOURCE_REVIEW_STALE")
    require(review.get("cases_sha256") == digest(cases), "OUTCOME_REVIEW_STALE")
    rows = episode_rows(episode, review, calls, trace_sha256, split)
    store = EvidenceStore(manifest["sources"])
    indexed = {case["id"]: case for case in cases}
    require(len(indexed) == len(cases), "OUTCOME_ID_DUPLICATE")
    grounding = episode.get("grounding")
    require(isinstance(grounding, dict), "GROUNDING_MISSING")
    require(set(grounding) == {step["id"] for step in episode["steps"]}, "GROUNDING_STEPS_MISMATCH")
    observed_targets = {}
    for step, row in zip(episode["steps"], rows, strict=True):
        require(step["action"]["kind"] == "fill", "GROUNDED_ACTION_UNSUPPORTED")
        proof = grounding[step["id"]]
        require(
            set(proof) == {"observation_call_id", "observation_source", "segments", "outcome_case_id"},
            "GROUNDING_SCHEMA_INVALID",
        )
        source_call = completed(calls, proof["observation_call_id"], {"ariaSnapshot", "innerText", "textContent"})
        call = calls[step["call_id"]]
        after(source_call, call)
        result = source_call["after"].get("result", {})
        source = result.get("snapshot") if source_call["before"]["method"] == "ariaSnapshot" else result.get("value")
        require(isinstance(source, str) and source, "BEFORE_OBSERVATION_MISSING")
        require(store.read(proof["observation_source"]) == source, "BEFORE_SOURCE_MISMATCH")
        segments = proof["segments"]
        require(
            isinstance(segments, list)
            and 0 < len(segments) <= 50
            and all(isinstance(part, str) and part and part in source for part in segments),
            "OBSERVATION_SEGMENT_NOT_GROUNDED",
        )
        require("\n".join(segments) == step["observation"]["text"], "OBSERVATION_TEXT_MISMATCH")
        for element in step["observation"]["elements"]:
            require(element["label"] in step["observation"]["text"], "ELEMENT_LABEL_NOT_OBSERVED")
        case = indexed[proof["outcome_case_id"]]
        require(
            case["site_family"] == episode["site_family"] and case["group_id"] == episode["group_id"],
            "OUTCOME_SCOPE_MISMATCH",
        )
        require(
            case["task"] == "field_mapping"
            and case["target"]["decision"] == "fill"
            and case["proof"].get("readback_stage") == "draft"
            and case["proof"]["level"] == "field_value",
            "DRAFT_FIELD_OUTCOME_REQUIRED",
        )
        ref = step["action"]["value_ref"]
        require(case["target"]["material_ref"] == ref, "ACTION_MATERIAL_MISMATCH")
        require(set(step["observation"]["reference_keys"]) <= set(manifest["bindings"]), "REFERENCE_SOURCE_MISSING")
        validate_case(case, store, manifest["bindings"], private_values)
        fill_end = call["after"].get("_wall_end_ms")
        require(finite_number(fill_end), "TRACE_ABSOLUTE_TIME_MISSING")
        require(fill_end < milliseconds(persistence_time(case["proof"], store)), "ACTION_AFTER_SAVED_OUTCOME")
        expected = store.read(manifest["bindings"][ref])
        actual = call["before"]["params"]["value"]
        require(comparison(expected, actual, case["proof"]["mode"]) == "match", "ACTION_VALUE_SOURCE_MISMATCH")
        clean_payload({"observation": step["observation"], "action": step["action"]}, private_values)
        # 해시로 숨긴 selector만 다른 동일 입력에 서로 다른 정답을 붙이지 않는다.
        model_input = row["messages"][1]["content"]
        action_hash = digest(step["action"])
        require(
            model_input not in observed_targets or observed_targets[model_input] == action_hash,
            "AMBIGUOUS_ACTION_OBSERVATION",
        )
        require(model_input not in observed_targets, "DUPLICATE_ACTION_EXAMPLE")
        observed_targets[model_input] = action_hash
        row["grounding"] = {
            "schema_version": VERSION,
            "outcome_case_id": case["id"],
            "outcome_case_sha256": digest(case),
            "manifest_sha256": digest(manifest),
            "before_call_id": proof["observation_call_id"],
            "before_source_sha256": digest(source),
            "level": "input_call_and_draft_field_readback",
        }
    return rows


def build(episode, review, trace, manifest, cases, splits, private_values, output):
    split = splits[episode["site_family"]]
    output = private_destination(output)
    # 실패 시 성공처럼 보이는 출력 폴더를 남기지 않는다. 원본은 변경하지 않는다.
    with tempfile.TemporaryDirectory(prefix=".grounded-trace-", dir=output.parent) as temporary:
        folder = Path(temporary) / "trace"
        # 입력 검수는 원본 .trace의 관찰/호출을 사용한다. 이미지·네트워크 본문은 풀지 않는다.
        calls = trace_calls(trace, folder, trace_members_only=True)
        attach_trace_times(calls, folder)
        rows = grounded_rows(episode, review, calls, file_hash(trace), split, manifest, cases, private_values)
    output.mkdir(mode=0o700)
    with (output / f"{split}.jsonl").open("x", encoding="utf-8") as stream:
        for row in rows:
            stream.write(json.dumps(row, ensure_ascii=False) + "\n")
    report = {
        "schema_version": VERSION,
        "accepted_fill_actions": len(rows),
        "split": split,
        "site_family": episode["site_family"],
        "group_id": episode["group_id"],
        "reviewer_kind": review["reviewer_kind"],
        "trace_sha256": file_hash(trace),
        "trace_read_scope": "original_trace_members_only",
        "episode_sha256": digest(episode),
        "manifest_sha256": digest(manifest),
        "cases_sha256": digest(cases),
        "output_sha256": file_hash(output / f"{split}.jsonl"),
        "notes": "승인 자료와 입력·저장 재조회가 연결된 입력 행동. 파일/선택/전체 자동 완주 또는 독립 사람 검수는 별도다.",
    }
    write_json(output / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser()
    for name in ["episode", "review", "trace", "manifest", "cases", "splits", "private-values", "out"]:
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    report = build(
        load_json(args.episode),
        load_json(args.review),
        args.trace,
        load_json(args.manifest),
        load_json(args.cases),
        load_json(args.splits),
        load_json(args.private_values),
        args.out,
    )
    print(json.dumps({key: report[key] for key in ["accepted_fill_actions", "split", "reviewer_kind"]}))


if __name__ == "__main__":
    main()
