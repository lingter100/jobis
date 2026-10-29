"""검수한 시연을 Trace와 대조해 내보낸다. 브라우저 실행·자동 정답 생성은 하지 않는다."""

import argparse
import hashlib
import json
import re
import tempfile
import zipfile
from collections import Counter
from pathlib import Path

from .contract import digest, validate_extraction
from .trace_capture import private_destination, unpack_trace, write_json

VERSION = "application-demonstration.v1"
ID = re.compile(r"[a-zA-Z0-9_-]{1,100}\Z")
REF = re.compile(r"(?:profile|answers)\.[a-zA-Z][a-zA-Z0-9_.]{0,80}\Z")
SENSITIVE = re.compile(
    r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}|\b01[016789][ -]?\d{3,4}[ -]?\d{4}\b|"
    r"\b\d{6}-[1-8]\d{6}\b|bearer\s+\S+|(?:password|authorization|cookie|access_token)\s*[:=]",
    re.IGNORECASE,
)
FINAL = re.compile(r"제출|지원\s*완료|동의|삭제|탈퇴|submit|consent|delete", re.IGNORECASE)
SAVE = re.compile(r"임시\s*저장|save\s+draft", re.IGNORECASE)
AUTH = re.compile(r"password|secret|token|cookie|authorization|비밀번호|인증\s*(번호|코드)|\botp\b", re.IGNORECASE)
REVIEW_CHECKS = {"personal_data_removed", "observation_precedes_action", "task_scope_checked", "source_checked"}


def require(condition, code):
    if not condition:
        raise ValueError(code)


def file_hash(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def trace_calls(trace, folder, *, trace_members_only=False):
    """압축 안전 검사 후 callId별 실제 실행 기록을 연결한다. 원문은 내보내지 않는다."""
    unpack_trace(trace, folder, trace_members_only=trace_members_only)
    calls = {}
    for path in folder.rglob("*.trace"):
        for line in path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            event = json.loads(line)
            require(isinstance(event, dict), "TRACE_EVENT_INVALID")
            kind = event.get("type")
            if kind in {"before", "after"}:
                call = calls.setdefault(event["callId"], {})
                require(kind not in call, "TRACE_DUPLICATE_CALL")
                call[kind] = event
    return calls


def completed(calls, call_id, methods):
    call = calls.get(call_id, {})
    require(set(call) == {"before", "after"}, "TRACE_CALL_INCOMPLETE")
    require(not call["after"].get("error"), "TRACE_CALL_FAILED")
    require(call["before"].get("method") in methods, "TRACE_METHOD_MISMATCH")
    require(call["after"]["endTime"] >= call["before"]["startTime"], "TRACE_TIME_INVALID")
    return call


def after(previous, following):
    require(following["before"]["startTime"] >= previous["after"]["endTime"], "TRACE_ORDER_INVALID")


def read_matches_fill(calls, fill_id, read_id, preceding=None):
    fill = completed(calls, fill_id, {"fill"})
    read = completed(calls, read_id, {"inputValue"})
    after(preceding or fill, read)
    fp, rp = fill["before"]["params"], read["before"]["params"]
    require(fp["selector"] == rp["selector"], "REREAD_FIELD_MISMATCH")
    require(isinstance(fp.get("value"), str) and bool(fp["value"]), "EMPTY_FILL")
    require(read["after"].get("result", {}).get("value") == fp["value"], "REREAD_VALUE_MISMATCH")


def clean_observation(observation):
    require(isinstance(observation, dict), "OBSERVATION_SCHEMA_INVALID")
    require(set(observation) == {"text", "elements", "reference_keys"}, "OBSERVATION_SCHEMA_INVALID")
    require(isinstance(observation["text"], str) and len(observation["text"]) <= 50_000, "TEXT_INVALID")
    require(isinstance(observation["elements"], list) and len(observation["elements"]) <= 200, "ELEMENTS_INVALID")
    require(isinstance(observation["reference_keys"], list), "REFERENCE_KEYS_INVALID")
    require(all(isinstance(v, str) and REF.fullmatch(v) for v in observation["reference_keys"]), "REFERENCE_INVALID")
    require(not any(AUTH.search(v) for v in observation["reference_keys"]), "AUTH_REFERENCE_BLOCKED")
    elements, seen = [], set()
    for element in observation["elements"]:
        require(isinstance(element, dict), "ELEMENT_SCHEMA_INVALID")
        require(set(element) == {"id", "role", "label", "selector_sha256"}, "ELEMENT_SCHEMA_INVALID")
        require(isinstance(element["id"], str) and ID.fullmatch(element["id"]), "ELEMENT_ID_INVALID")
        require(element["id"] not in seen, "ELEMENT_DUPLICATE")
        seen.add(element["id"])
        require(element["role"] in {"textbox", "button", "link", "combobox"}, "ROLE_INVALID")
        require(isinstance(element["label"], str) and 0 < len(element["label"]) <= 2000, "LABEL_INVALID")
        require(re.fullmatch(r"[a-f0-9]{64}", element["selector_sha256"]) is not None, "SELECTOR_HASH_INVALID")
        elements.append({k: element[k] for k in ("id", "role", "label")})
    return {"text": observation["text"], "elements": elements, "reference_keys": observation["reference_keys"]}


def checked_action(step, calls):
    action, proof, observation = step["action"], step["verification"], step["observation"]
    require(isinstance(action, dict) and isinstance(proof, dict), "ACTION_SCHEMA_INVALID")
    require(proof.get("status") == "verified", "STEP_NOT_VERIFIED")
    kind = action.get("kind")
    require(kind in {"fill", "click", "save_draft", "extract"}, "ACTION_NOT_ALLOWED")
    if kind == "extract":
        require(set(action) == {"kind", "result"}, "ACTION_SCHEMA_INVALID")
        call = completed(calls, step["call_id"], {"innerText", "textContent"})
        result = call["after"].get("result", {}).get("value")
        require(isinstance(result, str), "SOURCE_READ_MISSING")
        validate_extraction(action["result"], observation)
        validate_extraction(action["result"], {"text": result})
        return action
    keys = {"kind", "element_id", "value_ref"} if kind == "fill" else {"kind", "element_id"}
    require(set(action) == keys, "ACTION_SCHEMA_INVALID")
    element = next((e for e in observation["elements"] if e["id"] == action["element_id"]), None)
    require(element is not None, "ELEMENT_UNOBSERVED")
    call = completed(calls, step["call_id"], {"fill" if kind == "fill" else "click"})
    selector = call["before"]["params"]["selector"]
    require(digest(selector) == element["selector_sha256"], "TRACE_SELECTOR_MISMATCH")
    if kind != "fill":
        require(not FINAL.search(element["label"]) and not FINAL.search(selector), "FINAL_OR_CONSENT_BLOCKED")
    if kind == "fill":
        require(element["role"] == "textbox", "FILL_TARGET_INVALID")
        require(not AUTH.search(element["label"]), "AUTH_FIELD_BLOCKED")
        require(action["value_ref"] in observation["reference_keys"], "VALUE_REFERENCE_UNAVAILABLE")
        read_matches_fill(calls, step["call_id"], proof["read_call_id"])
    elif kind == "save_draft":
        require(element["role"] == "button" and SAVE.search(element["label"]), "DRAFT_TARGET_INVALID")
        reload = completed(calls, proof["reload_call_id"], {"reload"})
        after(call, reload)
        require(isinstance(proof["fields"], list) and 0 < len(proof["fields"]) <= 100, "DRAFT_FIELDS_MISSING")
        for field in proof["fields"]:
            fill = completed(calls, field["fill_call_id"], {"fill"})
            after(fill, call)
            read_matches_fill(calls, field["fill_call_id"], field["read_call_id"], reload)
    else:
        require(element["role"] in {"button", "link"} and not SAVE.search(element["label"]), "CLICK_TARGET_INVALID")
        read = completed(calls, proof["read_call_id"], {"innerText", "textContent"})
        after(call, read)
        require(isinstance(read["after"].get("result", {}).get("value"), str), "POST_ACTION_READ_MISSING")
    return action


def episode_rows(episode, review, calls, trace_sha256, split):
    require(isinstance(episode, dict) and isinstance(review, dict), "EPISODE_SCHEMA_INVALID")
    require(split in {"train", "dev", "test"}, "SPLIT_INVALID")
    require(episode["schema_version"] == VERSION, "EPISODE_VERSION_INVALID")
    for key in ("episode_id", "site_family", "group_id", "teacher"):
        require(isinstance(episode[key], str) and ID.fullmatch(episode[key]), "EPISODE_ID_INVALID")
    require(episode["environment"] in {"synthetic", "live"}, "ENVIRONMENT_INVALID")
    require(episode["trace_sha256"] == trace_sha256, "TRACE_HASH_MISMATCH")
    require(review["episode_sha256"] == digest(episode), "REVIEW_STALE")
    require(review["reviewer_kind"] in {"agent", "human"}, "REVIEWER_INVALID")
    require(all(review.get(key) is True for key in REVIEW_CHECKS), "REVIEW_INCOMPLETE")
    require(isinstance(episode["steps"], list) and 0 < len(episode["steps"]) <= 200, "STEPS_INVALID")
    rows, seen = [], set()
    previous = None
    for step in episode["steps"]:
        require(isinstance(step, dict), "STEP_SCHEMA_INVALID")
        require(ID.fullmatch(step["id"]) and step["id"] not in seen, "STEP_ID_DUPLICATE_OR_INVALID")
        require(step["call_id"] not in seen, "CALL_REUSED")
        seen.update((step["id"], step["call_id"]))
        observation = clean_observation(step["observation"])
        action = checked_action(step, calls)
        call = calls[step["call_id"]]
        if previous:
            after(previous, call)
        previous = call
        payload = {"observation": observation, "action": action}
        require(not SENSITIVE.search(json.dumps(payload, ensure_ascii=False)), "SENSITIVE_TEXT_DETECTED")
        rows.append(
            {
                "id": episode["episode_id"] + "/" + step["id"],
                "split": split,
                "site_family": episode["site_family"],
                "group_id": episode["group_id"],
                "environment": episode["environment"],
                "teacher": episode["teacher"],
                "reviewer_kind": review["reviewer_kind"],
                "trace_sha256": trace_sha256,
                "episode_sha256": digest(episode),
                "messages": [
                    {
                        "role": "system",
                        "content": "관찰한 요소로 다음 동작 JSON을 선택한다. 입력은 자료 참조를 사용한다. 최종 제출은 하지 않는다.",
                    },
                    {"role": "user", "content": json.dumps(observation, ensure_ascii=False)},
                    {"role": "assistant", "content": json.dumps(action, ensure_ascii=False)},
                ],
            }
        )
    return rows


def build_dataset(entries, splits, output):
    """한 플랫폼 전체를 같은 split에 둔다. 실패 사례는 원본을 남기고 사유 코드만 보고한다."""
    require(isinstance(splits, dict) and bool(splits), "SPLIT_PLAN_EMPTY")
    require(all(v in {"train", "dev", "test"} for v in splits.values()), "SPLIT_INVALID")
    require(isinstance(entries, list) and 0 < len(entries) <= 10_000, "INPUT_LIST_INVALID")
    output = private_destination(output)
    output.mkdir(parents=True, mode=0o700)
    rows, reports, seen_episodes, seen_traces, groups = [], [], set(), set(), {}
    for index, entry in enumerate(entries):
        try:
            episode, review = load_json(entry["episode"]), load_json(entry["review"])
            trace_sha256 = file_hash(entry["trace"])
            split = splits[episode["site_family"]]
            require(episode["episode_id"] not in seen_episodes and trace_sha256 not in seen_traces, "DUPLICATE_EPISODE")
            group = episode["group_id"]
            require(group not in groups or groups[group] == split, "GROUP_SPLIT_LEAKAGE")
            # 내보낼 폴더 안에 민감 원본을 섞지 않는다. 원래 ZIP은 입력 위치에 보존한다.
            with tempfile.TemporaryDirectory(prefix=".trace-review-", dir=output.parent) as temporary:
                calls = trace_calls(entry["trace"], Path(temporary) / "unpacked")
                accepted = episode_rows(episode, review, calls, trace_sha256, split)
            rows.extend(accepted)
            seen_episodes.add(episode["episode_id"])
            seen_traces.add(trace_sha256)
            groups[group] = split
            reports.append({"input_index": index, "status": "accepted", "steps": len(accepted)})
        except (ValueError, KeyError, TypeError, OSError, zipfile.BadZipFile, NotImplementedError) as error:
            # 예외에 원문/경로/개인정보가 있을 수 있어 고정 코드만 기록한다.
            code = (
                str(error)
                if isinstance(error, ValueError) and re.fullmatch(r"[A-Z_]+", str(error))
                else "INVALID_INPUT"
            )
            reports.append({"input_index": index, "status": "quarantined", "reason": code})
    for split in ("train", "dev", "test"):
        with (output / f"{split}.jsonl").open("x", encoding="utf-8") as stream:
            for row in rows:
                if row["split"] == split:
                    stream.write(json.dumps(row, ensure_ascii=False) + "\n")
    report = {
        "schema_version": VERSION,
        "cases": reports,
        "accepted_steps": len(rows),
        "split_counts": dict(Counter(r["split"] for r in rows)),
        "environment_counts": dict(Counter(r["environment"] for r in rows)),
        "split_plan": splits,
        "files": {f"{s}.jsonl": file_hash(output / f"{s}.jsonl") for s in ("train", "dev", "test")},
        "notes": "검수자의 판단을 보존한다. 개인정보 패턴 검사와 Trace 대조는 독립 정답·완전 비식별·서버 저장을 보증하지 않는다.",
    }
    write_json(output / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--inputs", type=Path, required=True)
    parser.add_argument("--splits", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    report = build_dataset(load_json(args.inputs), load_json(args.splits), args.out)
    print(json.dumps({"accepted_steps": report["accepted_steps"], "cases": report["cases"]}))
    if any(case["status"] != "accepted" for case in report["cases"]):
        raise SystemExit(2)


if __name__ == "__main__":
    main()
