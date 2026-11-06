"""동결된 의미 평가 원문을 제품의 최소 설명 계약으로 평가한다. 학습 입력을 만들지 않는다."""

import argparse
import asyncio
import hashlib
import json
import os
import secrets
import statistics
import time
from pathlib import Path

import httpx
from fastapi import FastAPI

from app.ai.material_match_router import Batch, local_endpoint, router


def convert(row):
    aliases = {c["material_ref"]: f"r{i}" for i, c in enumerate(row["candidates"])}
    if len(aliases) != len(row["candidates"]) or row["gold"] is not None and row["gold"] not in aliases:
        raise ValueError("GOLD_REFERENCE_INVALID")
    fields = {k: row["field"][k] for k in ("kind", "label", "required", "max_length", "accept")}
    if fields["kind"] == "text":
        fields["kind"] = "input"
    candidates = [{**c, "material_ref": aliases[c["material_ref"]], "application": "selected"}
                  for c in row["candidates"]]
    payload = {"contract_version": "material-match.v1", "items": [
        {"field_ref": "q0", "field": fields, "candidates": candidates}]}
    if candidates:
        Batch.model_validate(payload)
    return {"id": row["id"], "family": row["family"], "condition": row["condition"],
            "gold": aliases.get(row["gold"]), "payload": payload if candidates else None}


def freeze(source, out):
    from .match_evaluate import load_rows

    rows = [convert(row) for row in load_rows(source, "test")]
    out.mkdir(parents=True, exist_ok=False)
    content = "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows).encode()
    (out / "cases.jsonl").write_bytes(content)
    report = {"schema": "product-material-eval.v1", "cases": len(rows), "synthetic_only": True,
              "source_split": "test", "source_sha256": hashlib.sha256((source / "test.jsonl").read_bytes()).hexdigest(),
              "cases_sha256": hashlib.sha256(content).hexdigest(), "training": False,
              "limitations": ["기존 평가 문항의 제품 계약 변환이며 새 독립 사이트가 아니다", "중앙 후보 필터와 브라우저 실행 점수는 별도"]}
    (out / "manifest.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


async def evaluate(data, out, endpoint, model_ref, policy="single"):
    local_endpoint(endpoint)
    if policy not in {"single", "order_consensus"}:
        raise ValueError("MATERIAL_POLICY_INVALID")
    manifest = json.loads((data / "manifest.json").read_text(encoding="utf-8"))
    raw = (data / "cases.jsonl").read_bytes()
    if manifest["schema"] != "product-material-eval.v1" or hashlib.sha256(raw).hexdigest() != manifest["cases_sha256"]:
        raise ValueError("EVALUATION_CHANGED")
    rows = [json.loads(line) for line in raw.decode().splitlines()]
    if len(rows) != manifest["cases"]:
        raise ValueError("CASE_COUNT_CHANGED")
    for row in rows:
        if row["payload"] is not None:
            Batch.model_validate(row["payload"])
    out.mkdir(parents=True, exist_ok=False)
    token = secrets.token_urlsafe(32)
    os.environ.update(FORM_OBSERVATION_TOKEN=token, MATERIAL_MATCH_ENABLED="true",
                      MATERIAL_MATCH_ENDPOINT=endpoint, MATERIAL_MATCH_MODEL="jobis-dom4b", MATERIAL_MATCH_MODEL_REF=model_ref,
                      MATERIAL_MATCH_POLICY=policy)
    app = FastAPI(); app.include_router(router)
    results = []
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://product.test") as client:
        for row in rows:
            start = time.perf_counter()
            response = (await client.post("/internal/material-match/suggest", json=row["payload"],
                                         headers={"Authorization": "Bearer " + token})) if row["payload"] else None
            elapsed = time.perf_counter() - start
            status = response.status_code if response else 200
            selected = response.json()["suggestions"][0]["material_ref"] if response and status == 200 else None
            result = {k: row[k] for k in ("id", "family", "condition", "gold")}
            result.update(selected=selected, status=status, seconds=elapsed, model_called=response is not None,
                          model_requests=int(response.headers.get("X-Material-Model-Requests", "0")) if response else 0,
                          correct=status == 200 and selected == row["gold"])
            results.append(result)
            with (out / "predictions.jsonl").open("a", encoding="utf-8") as stream:
                stream.write(json.dumps(result, ensure_ascii=False) + "\n")
            if len(results) % 10 == 0:
                print(json.dumps({"evaluated": len(results), "correct": sum(r["correct"] for r in results)}), flush=True)
    times = sorted(r["seconds"] for r in results if r["model_called"])
    report = {"cases": len(rows), "correct": sum(r["correct"] for r in results),
              "wrong_selection": sum(r["status"] == 200 and r["selected"] is not None and not r["correct"] for r in results),
              "missed_selection": sum(r["status"] == 200 and r["selected"] is None and r["gold"] is not None for r in results),
              "errors": sum(r["status"] != 200 for r in results),
              "positive": sum(r["gold"] is not None for r in results),
              "correct_abstention": sum(r["gold"] is None and r["correct"] for r in results),
              "p50_seconds": statistics.median(times) if times else None,
              "p95_seconds": times[int((len(times)-1)*.95)] if times else None,
              "by_condition": {condition: {"n": sum(r["condition"] == condition for r in results),
                  "correct": sum(r["condition"] == condition and r["correct"] for r in results)}
                  for condition in sorted({r["condition"] for r in results})},
              "model_ref": model_ref, "data_sha256": manifest["cases_sha256"], "synthetic_only": True,
              # model_calls는 기존 보고서 호환용 문항 수다. 실제 요청 수는 inference_requests다.
              "model_calls": len(times), "model_correct": sum(r["model_called"] and r["correct"] for r in results),
              "policy": policy, "model_decisions": len(times),
              "inference_requests": sum(r["model_requests"] for r in results),
              "no_candidate_cases": len(rows)-len(times), "browser_actions": 0, "training": False}
    (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--data", required=True, type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--endpoint")
    parser.add_argument("--model-ref")
    parser.add_argument("--policy", choices=["single", "order_consensus"], default="single")
    args = parser.parse_args()
    if args.source:
        report = freeze(args.source, args.data)
    else:
        if not all((args.out, args.endpoint, args.model_ref)):
            parser.error("평가에는 --out --endpoint --model-ref가 필요합니다")
        report = asyncio.run(evaluate(args.data, args.out, args.endpoint, args.model_ref, args.policy))
    print(json.dumps(report, ensure_ascii=False))
