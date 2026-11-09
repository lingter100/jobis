"""EXP-0170: 개발 사이트에서 문장 질의별 추천 상위 후보와 재순위 입력 글을 모은다 (S15P31B103-348).

화면과 같은 순서로 요청한다: 문장 해석 API → 추천 API(limit=30). 후보마다 사이트 분석 API의 label을
recommend.compact로 줄여, 서버가 재순위 작업자에게 보낼 글(app/rerank.py)을 같은 함수로 만든다.

  uv run python notebooks/recommend_eval/rerank_site_collect.py --queries a.jsonl b.jsonl --out candidates.jsonl
- 입력 한 줄: {"id", "text"} (EXP-0165 문장 세트)
- 출력 한 줄: {"qid", "text", "parse", "request", "counts", "seeker", "items": [{"id", "title", "company",
  "keywordMatched", "posting"}]}. 공고 요약이 들어 있으므로 Git에 넣지 않는다.
"""
import argparse
import json
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app import rerank  # noqa: E402
from app.recommend import compact  # noqa: E402

UA = {"User-Agent": "jobis-eval/1.0 (EXP-0170)"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--origin", default="https://k15b103.p.ssafy.io:28443")
    ap.add_argument("--queries", nargs="+", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--limit", type=int, default=rerank.CANDIDATES)
    a = ap.parse_args()
    queries = []
    for path in a.queries:
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                row = json.loads(line)
                queries.append({"qid": f"{path.stem}:{row['id']}", "text": row["text"]})
    client = httpx.Client(base_url=a.origin, headers=UA, timeout=60)
    facts_cache = {}

    def facts_of(posting_id):
        if posting_id not in facts_cache:
            r = client.get(f"/api/v1/job-postings/{posting_id}/analysis")
            positions = r.json().get("positions", []) if r.status_code == 200 else []
            facts_cache[posting_id] = {p["rowId"]: compact(p.get("label")) for p in positions
                                       if p.get("status") == "ok" and p.get("label")}
        return facts_cache[posting_id]

    started = time.time()
    with a.out.open("w", encoding="utf-8") as f:
        for n, q in enumerate(queries, 1):
            parsed = client.post("/api/v1/job-postings/recommendations/parse", json={"text": q["text"]}).json()
            profile = {"skills": parsed["profile"]["skills"][:50], "keywords": parsed["profile"].get("keywords", [])[:20],
                       "experiences": parsed["profile"].get("experiences", [])[:30]}
            request = {"conditions": parsed["conditions"], "profile": profile, "limit": a.limit}
            rec = client.post("/api/v1/job-postings/recommendations", json=request).json()
            items = []
            for item in rec["items"]:
                facts = facts_of(item["id"])
                items.append({"id": item["id"], "title": item.get("title"), "company": item.get("companyName"),
                              "keywordMatched": item["recommendation"].get("keywordMatched", False),
                              "posting": rerank.posting_text(item, facts.get)})
            f.write(json.dumps({"qid": q["qid"], "text": q["text"], "parse": {"source": parsed.get("source"),
                                "fallbackReason": parsed.get("fallbackReason")}, "request": request,
                                "counts": rec.get("counts"), "analysisSource": rec.get("analysisSource"),
                                "seeker": rerank.seeker_text(request["conditions"], profile), "items": items},
                               ensure_ascii=False) + "\n")
            print(f"[collect] {n}/{len(queries)} 후보 {len(items)} 분석 캐시 {len(facts_cache)} {time.time() - started:.0f}초",
                  flush=True)


if __name__ == "__main__":
    main()
