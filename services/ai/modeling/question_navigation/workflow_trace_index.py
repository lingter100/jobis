"""실제 지원 단계와 Trace 호출의 시간 구간을 연결한다. 학습 정답을 생성하지 않는다."""

import argparse
import json
import math
import re
import tempfile
from collections import Counter
from datetime import datetime
from pathlib import Path

from .contract import digest
from .demonstration_dataset import file_hash, require
from .trace_capture import private_destination, unpack_trace, write_json

VERSION = "workflow-trace-index.v1"
METHODS = {"click", "fill", "press", "goto", "reload", "selectOption", "check", "uncheck", "setInputFiles"}
ACTION_KINDS = {"navigate", "click", "fill", "select", "upload", "save_draft", "reopen"}
OBSERVATION_KINDS = {"observe", "inspect", "extract", "extract_questions", "verify_saved"}
BOUNDARY = re.compile(
    r"인증|비밀번호|동의|로그인|password|secret|token|cookie|\bauth|consent|login|terms", re.IGNORECASE
)


def milliseconds(value):
    require(isinstance(value, str), "STEP_TIME_INVALID")
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError as exc:
        raise ValueError("STEP_TIME_INVALID") from exc
    require(parsed.tzinfo is not None, "STEP_TIMEZONE_REQUIRED")
    return parsed.timestamp() * 1000


def finite_number(value):
    return type(value) in {int, float} and math.isfinite(value)


def read_calls(trace):
    """ZIP 안전 검사를 재사용한다. 시계 기준 없는 Trace는 추측하여 연결하지 않는다."""
    trace_sha = file_hash(trace)
    output = []
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp) / "trace"
        unpack_trace(trace, folder)
        for path in sorted(folder.rglob("*.trace")):
            events = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
            anchors = [e for e in events if e.get("type") == "context-options"]
            require(len(anchors) == 1, "TRACE_CLOCK_ANCHOR_REQUIRED")
            anchor = anchors[0]
            require(
                finite_number(anchor.get("wallTime")) and finite_number(anchor.get("monotonicTime")),
                "TRACE_CLOCK_ANCHOR_INVALID",
            )
            offset = anchor["wallTime"] - anchor["monotonicTime"]
            calls = {}
            for event in events:
                kind = event.get("type")
                if kind in {"before", "after"}:
                    call = calls.setdefault(event["callId"], {})
                    require(kind not in call, "TRACE_DUPLICATE_CALL")
                    call[kind] = event
            for call_id, call in calls.items():
                before, after = call.get("before", {}), call.get("after", {})
                if before.get("method") not in METHODS:
                    continue
                start, end = before.get("startTime"), after.get("endTime")
                require(finite_number(start), "TRACE_START_INVALID")
                require(end is None or (finite_number(end) and end >= start), "TRACE_END_INVALID")
                params = before.get("params", {})
                selector = params.get("selector")
                # 입력값·파일명·URL·결과 원문·오류 메시지·원본 ID를 출력하지 않는다.
                output.append(
                    {
                        "trace_sha256": trace_sha,
                        "call_key": digest([trace_sha, path.relative_to(folder).as_posix(), call_id]),
                        "selector_sha256": digest(selector) if isinstance(selector, str) else None,
                        "method": before["method"],
                        "start_ms": offset + start,
                        "end_ms": offset + end if end is not None else None,
                        "failed": bool(after.get("error")),
                        "complete": "after" in call and end is not None,
                    }
                )
    require(output, "TRACE_ACTIONS_MISSING")
    return output


def align_events(workflow, calls):
    events = workflow.get("events")
    require(isinstance(events, list) and events, "WORKFLOW_EVENTS_REQUIRED")
    rows = []
    previous_end = None
    for index, event in enumerate(events):
        row = {"event_index": index, "event_sha256": digest(event), "calls": []}
        rows.append(row)
        action = event.get("action", {})
        kind = action.get("kind")
        if BOUNDARY.search(json.dumps(action, ensure_ascii=False)):
            row["status"] = "authorization_boundary"
            continue
        if kind not in ACTION_KINDS | OBSERVATION_KINDS:
            row["status"] = "unsupported_action"
            continue
        row["action_kind"] = kind
        try:
            start, end = milliseconds(event.get("startedAt")), milliseconds(event.get("finishedAt"))
            before = milliseconds((event.get("before") or {}).get("at"))
            after = milliseconds((event.get("after") or {}).get("at"))
            require(before <= start <= end <= after, "STEP_TIME_ORDER_INVALID")
            require(previous_end is None or previous_end <= start, "STEP_TIME_OVERLAP")
            previous_end = end
        except ValueError as exc:
            row.update(status="invalid_time", reason=str(exc))
            continue
        overlapping = [c for c in calls if c["start_ms"] <= end and (c["end_ms"] is None or c["end_ms"] >= start)]
        row["calls"] = overlapping
        if event.get("status") != "completed":
            row["status"] = "workflow_failed_or_unverified"
        elif any(not c["complete"] or c["failed"] for c in overlapping):
            row["status"] = "trace_failed_or_incomplete"
        elif any(c["start_ms"] < start or c["end_ms"] > end for c in overlapping):
            row["status"] = "ambiguous_time_boundary"
        elif kind in OBSERVATION_KINDS:
            row["status"] = "observation_only" if not overlapping else "unexpected_action_in_observation"
        elif not overlapping:
            row["status"] = "no_action_call"
        else:
            row["status"] = "single_call_needs_review" if len(overlapping) == 1 else "composite_needs_review"
    # 호출이 두 의미 단계에 걸렸다면 양쪽 모두 검수 필요 상태를 유지한다.
    owners = Counter(c["call_key"] for row in rows for c in row["calls"])
    for row in rows:
        if row["status"] in {"single_call_needs_review", "composite_needs_review"} and any(
            owners[c["call_key"]] > 1 for c in row["calls"]
        ):
            row["status"] = "ambiguous_shared_call"
    return rows


def build_index(workflow_path, traces, out):
    out = private_destination(out)
    trace_hashes = [file_hash(path) for path in traces]
    require(len(trace_hashes) == len(set(trace_hashes)), "DUPLICATE_TRACE")
    workflow = json.loads(Path(workflow_path).read_text(encoding="utf-8"))
    calls = [call for path in traces for call in read_calls(path)]
    rows = align_events(workflow, calls)
    linked = {call["call_key"] for row in rows for call in row["calls"]}
    report = {
        "schema_version": VERSION,
        "workflow_sha256": file_hash(workflow_path),
        "trace_sha256": trace_hashes,
        "steps": len(rows),
        "trace_action_calls": len(calls),
        "linked_action_calls": len(linked),
        "unlinked_action_calls": len(calls) - len(linked),
        "statuses": dict(Counter(row["status"] for row in rows)),
        "training_examples": 0,
        "training_use": "not_approved",
        "interpretation": "time correlation only; field, authorization and outcome review required",
    }
    out.mkdir(parents=True, mode=0o700)
    write_json(out / "index.json", rows)
    write_json(out / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workflow", type=Path, required=True)
    parser.add_argument("--trace", type=Path, nargs="+", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    report = build_index(args.workflow, args.trace, args.out)
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
