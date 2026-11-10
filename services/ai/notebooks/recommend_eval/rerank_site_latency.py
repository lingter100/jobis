"""EXP-0170 H3: 개발 사이트 재순위 API의 끝단 지연·모델 결과 비율과, 배포 경로의 순위 품질을 잰다 (S15P31B103-348).

수집 때(rerank_site_collect.py) 저장한 질의별 추천 요청을 화면과 같은 limit로 `/recommendations/rerank`에 순서대로 보낸다.

  uv run python notebooks/recommend_eval/rerank_site_latency.py --candidates candidates.jsonl \
      --judge judge_32b.jsonl --out site_h3.json [--burst 4]
- 지연: 요청 시작부터 응답 본문 수신까지(끝단). 후보가 있는 질의만 p50·p95를 낸다.
- 모델 결과 비율: 후보가 있는 질의 중 rerank.source == "model" 비율.
- 순위 품질: 응답의 ai.baseRank로 기본 순서(B)를 복원해 같은 후보 묶음에서 B와 사이트 순서(S)의 nDCG@10을 비교한다.
  수집 뒤 공고가 바뀌었을 수 있어, 두 순서의 상위 10개가 모두 32B 판정된 질의만 센다.
- --burst N: 같은 질의 N개를 동시에 보내 한 작업자를 나눠 쓸 때의 대기를 본다(계획 외 보조 측정).
"""
import argparse
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
from rerank_score import bootstrap, load, mean, ndcg

UA = {"User-Agent": "jobis-eval/1.0 (EXP-0170 H3)"}


def call(client, request):
    started = time.perf_counter()
    r = client.post("/api/v1/job-postings/recommendations/rerank", json=request)
    sec = time.perf_counter() - started
    body = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    return r.status_code, round(sec, 3), body


def pct(values, q):
    values = sorted(values)
    return values[min(len(values) - 1, max(0, round(q * len(values)) - 1))] if values else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--origin", default="https://k15b103.p.ssafy.io:28443")
    ap.add_argument("--candidates", required=True)
    ap.add_argument("--judge")
    ap.add_argument("--out", required=True)
    ap.add_argument("--limit", type=int, default=20)   # 화면 rerankRecommendations 기본값
    ap.add_argument("--burst", type=int, default=0)
    a = ap.parse_args()
    rows = load(a.candidates)
    judged = {(j["qid"], j["id"]): j["grade"] for j in load(a.judge)} if a.judge else {}
    client = httpx.Client(base_url=a.origin, headers=UA, timeout=60)

    per_query = []
    for n, row in enumerate(rows, 1):
        request = {**row["request"], "limit": a.limit}
        status, sec, body = call(client, request)
        info = body.get("rerank") or {}
        items = body.get("items") or []
        ais = [(it.get("recommendation") or {}).get("ai") or {} for it in items]
        result = {"qid": row["qid"], "status": status, "sec": sec, "source": info.get("source"),
                  "fallbackReason": info.get("fallbackReason"), "serverSec": info.get("seconds"),
                  "candidates": info.get("candidates"), "returned": len(items),
                  "scored": sum(x.get("score") is not None for x in ais),
                  "withEvidence": sum(bool(x.get("evidence")) for x in ais)}
        if judged and result["source"] == "model":
            ids = [it["id"] for it in items]
            base = [i for _, i in sorted((x.get("baseRank") or 999, i) for i, x in enumerate(ais))]
            grades = [judged.get((row["qid"], pid)) for pid in ids]
            top_ok = all(grades[i] is not None for i in list(range(min(10, len(ids)))) + base[:10])
            pool = [g for g in grades if g is not None]
            if top_ok and pool:
                g = [x if x is not None else 0 for x in grades]
                result["ndcg_B"], result["ndcg_S"] = ndcg(base, g), ndcg(list(range(len(ids))), g)
        per_query.append(result)
        print(f"[{n}/{len(rows)}] {status} {sec:.2f}s {result['source']} {result['fallbackReason'] or ''}", flush=True)

    with_cands = [q for q in per_query if (q["candidates"] or 0) > 0 or q["fallbackReason"] not in (None, "too_few_candidates")]
    secs = [q["sec"] for q in with_cands]
    model = [q for q in with_cands if q["source"] == "model"]
    valid = [q for q in per_query if q.get("ndcg_B") is not None and q.get("ndcg_S") is not None]
    diffs = [q["ndcg_S"] - q["ndcg_B"] for q in valid]
    summary = {"queries": len(rows), "limit": a.limit, "http200": sum(q["status"] == 200 for q in per_query),
               "withCandidates": len(with_cands), "tooFewCandidates": sum(q["fallbackReason"] == "too_few_candidates" for q in per_query),
               "sec_p50": pct(secs, 0.5), "sec_p95": pct(secs, 0.95), "sec_max": max(secs) if secs else None,
               "serverSec_p50": pct([q["serverSec"] for q in model if q["serverSec"] is not None], 0.5),
               "serverSec_p95": pct([q["serverSec"] for q in model if q["serverSec"] is not None], 0.95),
               "modelShare": round(len(model) / len(with_cands), 4) if with_cands else None,
               "fallbackReasons": {r: sum(q["fallbackReason"] == r for q in with_cands)
                                   for r in {q["fallbackReason"] for q in with_cands if q["fallbackReason"]}},
               "scoredShare": round(sum(q["scored"] for q in model) / max(1, sum(q["returned"] for q in model)), 4),
               "evidenceShare": round(sum(q["withEvidence"] for q in model) / max(1, sum(q["returned"] for q in model)), 4),
               "qualityQueries": len(valid), "ndcg10_B": mean([q["ndcg_B"] for q in valid]),
               "ndcg10_S": mean([q["ndcg_S"] for q in valid]),
               "S_minus_B": round(sum(diffs) / len(diffs), 4) if diffs else None,
               "S_minus_B_ci95": bootstrap(diffs) if diffs else None}
    summary["H3"] = (summary["sec_p95"] is not None and summary["sec_p95"] <= 6
                     and summary["modelShare"] is not None and summary["modelShare"] >= 0.95)

    if a.burst:
        request = {**rows[0]["request"], "limit": a.limit}
        with ThreadPoolExecutor(a.burst) as pool:
            got = list(pool.map(lambda _: call(httpx.Client(base_url=a.origin, headers=UA, timeout=60), request),
                                range(a.burst)))
        summary["burst"] = {"n": a.burst, "sec": sorted(s for _, s, _ in got),
                            "sources": [(b.get("rerank") or {}).get("source") for _, _, b in got]}
    Path(a.out).write_text(json.dumps({"summary": summary, "perQuery": per_query}, ensure_ascii=False, indent=1),
                           encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
