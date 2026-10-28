"""EXP-0034: 맞춤 공고 추천 관련도·조건 위반·지연 측정.

COLLECTOR_DB_PATH=<수집 DB> uv run python notebooks/recommend_eval/run_eval.py --out DIR   (services/ai 에서)
- 비교: A 기존 하이브리드 검색(질의 = 희망 직무 + 기술 4개, 조건 없음), B0 추천(조건만), B 추천(조건 + 기술·경험)
- 페르소나마다 시스템별 상위 10개 공고를 뽑아 DIR/pool.jsonl(판정용, 시스템 이름 없음, 순서 섞음)과
  DIR/runs.json(시스템별 순위)을 쓴다. 판정은 별도(Claude 판정자, 모델 출력 비공개)로 DIR/judgments.jsonl에 받는다.
- --score: 판정이 있으면 P@10·nDCG@10과 확인된 조건 위반 비율을 계산한다.
- 지연: B를 페르소나 12개 × 10회 순서대로 불러 p50·p95를 잰다(색인 생성 시간은 따로).
"""
import argparse
import hashlib
import json
import math
import random
import statistics
import time
from datetime import date
from pathlib import Path

from app import recommend, semantic
from app.job_postings import list_job_postings
from collector import details

HERE = Path(__file__).resolve().parent
K = 10


def violation(engine, posting, cond):
    """공고의 모든 직무가 조건 중 하나라도 확인된 값으로 어기면 True (추천 기준과 같은 판정)."""
    cond = {k: set(cond.get(k) or []) for k in ("categories", "employmentTypes", "companyTypes", "regions")}
    for i, (p, _) in enumerate(engine.pairs):
        if p is posting and engine.check(i, cond)[0]:
            return False
    return True


def summary(engine, posting):
    rows = []
    for i, (p, pos) in enumerate(engine.pairs):
        if p is not posting:
            continue
        fact = engine.facts[i] or {}
        rows.append({"name": pos["name"], "category": pos["category"], "employmentTypes": pos.get("employmentTypes"),
                     "location": fact.get("location") or "정보 없음",
                     "requirements": fact.get("requirements", [])[:8], "preferred": fact.get("preferred", [])[:5]})
    return {"company": posting["companyName"], "companyType": posting.get("companyType"), "title": posting["title"],
            "positions": rows[:4]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--score", action="store_true")
    ap.add_argument("--as-of", type=date.fromisoformat, default=date.today(),
                    help="진행 중 공고 기준일. 다른 날 다시 채점할 때 처음 실행한 날로 고정한다 (EXP-0038)")
    ap.add_argument("--personas", type=Path, default=HERE / "personas.json", help="EXP-0037: 학습용 가상 구직자 파일")
    ap.add_argument("--candidates", type=int, help="EXP-0036: 추천(B) 상위 N개를 LLM 재순위 입력으로 쓴다")
    ap.add_argument("--rerank", type=Path, nargs="*", default=[],
                    help="EXP-0036: rerank_llm.py 결과. 시스템 L_<이름>(LLM 점수순)·F_<이름>(원래 순위와 RRF)을 더한다")
    a = ap.parse_args()
    personas = json.loads(a.personas.read_text(encoding="utf-8"))
    con = details.connect()
    items = list_job_postings(con, since=a.as_of)
    t0 = time.time()
    index = semantic.Index(con, items)
    t1 = time.time()
    engine = recommend.Recommender(con, items, index)
    t2 = time.time()
    by_id = {p["id"]: p for p in items}
    runs = {}
    for ps in personas:
        q = " ".join(ps["profile"]["keywords"] + ps["profile"]["skills"][:4])
        runs[ps["id"]] = {
            "A": [p["id"] for p in index.search(q, K)],
            "B0": [p["id"] for p in engine.recommend(ps["conditions"], {}, K)["items"]],
            "B": [p["id"] for p in engine.recommend(ps["conditions"], ps["profile"], K)["items"]],
        }
    a.out.mkdir(parents=True, exist_ok=True)
    if a.candidates:
        rows = []
        for ps in personas:
            ranked = [p["id"] for p in engine.recommend(ps["conditions"], ps["profile"], a.candidates)["items"]]
            for rank, pid in enumerate(ranked):
                rows.append({"key": hashlib.sha1(f"{ps['id']}|{pid}".encode()).hexdigest()[:12], "rank": rank,
                             "postingId": pid, "persona": {k: ps[k] for k in ("id", "summary", "conditions", "profile")},
                             "posting": summary(engine, by_id[pid])})
        (a.out / "candidates.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows),
                                                encoding="utf-8")
        print(f"후보 {len(rows)}개")
        return
    for path in a.rerank:
        add_reranked(runs, path, a.out)
    if a.score:
        score(a.out, personas, runs, engine, by_id)
        return
    # 판정 묶음: 페르소나·공고 쌍을 한 번씩만, 시스템 이름 없이 섞어서
    rng = random.Random(20261027)
    pool = []
    for ps in personas:
        ids = sorted({pid for run in runs[ps["id"]].values() for pid in run})
        rng.shuffle(ids)
        for pid in ids:
            key = hashlib.sha1(f"{ps['id']}|{pid}".encode()).hexdigest()[:12]
            pool.append({"key": key, "persona": {k: ps[k] for k in ("id", "summary", "conditions", "profile")},
                         "posting": summary(engine, by_id[pid]), "postingId": pid})
    (a.out / "pool.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in pool), encoding="utf-8")
    (a.out / "runs.json").write_text(json.dumps(runs, ensure_ascii=False, indent=1), encoding="utf-8")
    # 지연
    lat = []
    for _ in range(10):
        for ps in personas:
            s = time.perf_counter()
            engine.recommend(ps["conditions"], ps["profile"], 20)
            lat.append((time.perf_counter() - s) * 1000)
    lat.sort()
    info = {"postings": len(items), "positions": len(engine.pairs), "analyzed": sum(1 for f in engine.facts if f),
            "facts_source": engine.facts_source, "search_index_s": round(t1 - t0, 2), "recommend_index_s": round(t2 - t1, 2),
            "latency_ms": {"n": len(lat), "p50": round(statistics.median(lat), 1), "p95": round(lat[int(0.95 * len(lat)) - 1], 1),
                           "max": round(lat[-1], 1)}, "pool": len(pool)}
    (a.out / "info.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(info, ensure_ascii=False))


def add_reranked(runs, path, out):
    """후보 파일의 원래 순위와 LLM 점수로 L(점수순, 같으면 원래 순위)·F(두 순위의 RRF) 순위를 만든다."""
    cands = [json.loads(x) for x in (out / "candidates.jsonl").read_text(encoding="utf-8").split("\n") if x.strip()]
    scores = {}
    for line in path.read_text(encoding="utf-8").split("\n"):
        if line.strip():
            r = json.loads(line)
            scores[r["key"]] = r.get("score")
    name = path.stem.replace("scores_", "")
    by_persona = {}
    for c in cands:
        by_persona.setdefault(c["persona"]["id"], []).append(c)
    for pid, cs in by_persona.items():
        cs.sort(key=lambda c: c["rank"])
        llm = sorted(cs, key=lambda c: (-(scores.get(c["key"]) or 0), c["rank"]))
        runs[pid][f"L_{name}"] = [c["postingId"] for c in llm[:K]]
        llm_rank = {c["key"]: i for i, c in enumerate(llm)}
        fused = sorted(cs, key=lambda c: -(1 / (60 + c["rank"] + 1) + 1 / (60 + llm_rank[c["key"]] + 1)))
        runs[pid][f"F_{name}"] = [c["postingId"] for c in fused[:K]]


def score(out, personas, runs, engine, by_id):
    judged = {}
    for line in (out / "judgments.jsonl").read_text(encoding="utf-8").split("\n"):
        if line.strip():
            r = json.loads(line)
            judged[r["key"]] = int(r["grade"])
    report = {}
    for system in list(next(iter(runs.values()))):
        p10, ndcg, viol, unjudged = [], [], [], 0
        for ps in personas:
            ranked = runs[ps["id"]][system]
            grades = []
            for pid in ranked:
                key = hashlib.sha1(f"{ps['id']}|{pid}".encode()).hexdigest()[:12]
                g = judged.get(key)
                unjudged += g is None
                grades.append(g or 0)
                viol.append(violation(engine, by_id[pid], ps["conditions"]))
            p10.append(sum(g >= 1 for g in grades) / K)
            dcg = sum((2 ** g - 1) / math.log2(r + 2) for r, g in enumerate(grades))
            ideal = sorted(grades, reverse=True)
            # 이상적 순위는 이 페르소나에 대해 판정한 모든 공고에서 고른다 (시스템 간 비교 가능)
            all_grades = sorted((judged.get(hashlib.sha1(f"{ps['id']}|{pid}".encode()).hexdigest()[:12]) or 0
                                 for pid in {x for run in runs[ps["id"]].values() for x in run}), reverse=True)[:K]
            idcg = sum((2 ** g - 1) / math.log2(r + 2) for r, g in enumerate(all_grades or ideal))
            ndcg.append(dcg / idcg if idcg else 0.0)
        report[system] = {"P@10(grade>=1)": round(statistics.mean(p10), 3), "nDCG@10": round(statistics.mean(ndcg), 3),
                          "violation_rate": round(sum(viol) / max(len(viol), 1), 3), "returned": len(viol),
                          "unjudged": unjudged, "per_persona_P@10": [round(x, 1) for x in p10]}
    (out / "score.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
