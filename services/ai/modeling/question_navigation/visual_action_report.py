"""모델 행동 실행의 저장 결과와 서버 지연을 집계한다. 합성 성공을 실사이트 성능으로 확대하지 않는다."""

from __future__ import annotations

import argparse
import json
import math
from collections import Counter
from pathlib import Path

from modeling.question_navigation.local_form_lab import cases
from modeling.question_navigation.public_browser_data import digest, write_json


def percentile(values: list[float], quantile: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    position = (len(ordered) - 1) * quantile
    low, high = math.floor(position), math.ceil(position)
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


def summarize(root: Path) -> dict:
    results = json.loads((root / "results.json").read_text(encoding="utf-8"))
    definitions = {c["id"]: c for c in cases(4)}
    identifiers = [r["case"] for r in results]
    if len(set(identifiers)) != len(identifiers):
        raise ValueError("중복 평가 흐름")
    stats = Counter()
    delays = []
    outputs = []
    evidence = []
    for result in results:
        case = definitions[result["case"]]
        folder = root / case["id"]
        path = root / "saved" / (case["id"] + ".json")
        saved = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        fields = saved.get("fields", {})
        stats["flows"] += 1
        stats["success"] += result["success"]
        stats[case["split"] + "_flows"] += 1
        stats[case["split"] + "_success"] += result["success"]
        stats["saved_flows"] += path.exists()
        stats["expected_fields"] += len(case["expected"])
        stats["exact_fields"] += sum(fields.get(k) == v for k, v in case["expected"].items())
        stats["missing_fields"] += sum(k not in fields or fields[k] == "" for k in case["expected"])
        stats["wrong_nonempty_fields"] += sum(k in fields and fields[k] != "" and fields[k] != v
                                               for k, v in case["expected"].items())
        stats["expected_files"] += len(case["provided_files"])
        for key in case["provided_files"]:
            source = root / ("synthetic-photo.png" if key == "photo" else "synthetic-evidence.txt")
            found = saved.get("files", {}).get(key, {})
            stats["exact_files"] += found.get("sha256") == digest(source) and found.get("size") == source.stat().st_size
            stats["missing_files"] += not found
        stats["unexpected_files"] += len(set(saved.get("files", {})) - set(case["provided_files"]))
        stats["executed_or_rejected_action_records"] += result["steps"]
        for response_path in sorted(folder.glob("*-response.json")):
            response = json.loads(response_path.read_text(encoding="utf-8"))
            timing = response.get("_jobis_server_wall_seconds")
            if timing is not None:
                delays.append(timing)
            if "usage" in response:
                outputs.append(response["usage"].get("completion_tokens", 0))
        evidence.append({"case": case["id"], "split": case["split"], "error": result["error"],
                         "steps": result["steps"], "success": result["success"],
                         "progress_sha256": digest(folder / "progress.json"),
                         "reopened_sha256": digest(folder / "reopened-fields.json")})
    return {"counts": dict(stats), "flow_success_rate": stats["success"] / stats["flows"],
            "persisted_field_accuracy": stats["exact_fields"] / stats["expected_fields"],
            "server_http_seconds": {"samples": len(delays), "p50": percentile(delays, .5),
                                     "p95": percentile(delays, .95), "sum": sum(delays)},
            "completion_tokens": {"samples": len(outputs), "p50": percentile(outputs, .5)},
            "errors": dict(Counter(r["error"] for r in results if r["error"])),
            "synthetic_only": True, "independent_real_platforms": 0,
            "evidence": evidence, "results_sha256": digest(root / "results.json"),
            "system_prompt_sha256": digest(root / "system-prompt.txt"),
            "queue_roundtrip_is_product_latency": False}


def compare(before: Path, after: Path) -> dict:
    base, candidate = summarize(before), summarize(after)
    if [(x["case"], x["split"]) for x in base["evidence"]] != [(x["case"], x["split"]) for x in candidate["evidence"]]:
        raise ValueError("동일 흐름/분할이 아닌 전후 비교")
    if base["system_prompt_sha256"] != candidate["system_prompt_sha256"]:
        raise ValueError("프롬프트가 다른 전후 비교")
    return {"baseline": base, "candidate": candidate,
            "success_rate_delta": candidate["flow_success_rate"] - base["flow_success_rate"],
            "release_eligible": False,
            "release_blockers": ["합성 동일 렌더러 시험만으로 실사이트 일반화 미검증",
                                  "사용자 소유권/승인 버전과 실제 문항 근거 계약 연결 미완료"],
            "decision": "실행 파이프라인 시험이며 제품 자동 승격 금지"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--before", type=Path, required=True)
    parser.add_argument("--after", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    result = compare(args.before, args.after) if args.after else summarize(args.before)
    if args.out.exists():
        raise FileExistsError(args.out)
    write_json(args.out, result)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
