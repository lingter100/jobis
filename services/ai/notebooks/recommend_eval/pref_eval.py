"""EXP-0046: 선호 조건 가산(P)과 선호 무시(B)의 추천 품질 비교.

COLLECTOR_DB_PATH=<DB> PYTHONPATH=. uv run python notebooks/recommend_eval/pref_eval.py --out DIR [--score]
- 페르소나: personas_pref.json(필수 조건·선호) + personas.json(같은 id의 기술·경험).
- DIR/pool.jsonl(판정용, 시스템 이름 없음, 순서 섞음)과 DIR/runs.json을 쓴다. --score는 DIR/judgments.jsonl로 채점한다.
"""
import argparse
import hashlib
import json
import math
import random
import statistics
from datetime import date
from pathlib import Path

from run_eval import summary

from app import recommend
from app.job_postings import list_job_postings
from collector import details

HERE = Path(__file__).resolve().parent
K = 10
AS_OF = date(2026, 10, 27)


def personas():
    profiles = {p["id"]: p for p in json.loads((HERE / "personas.json").read_text(encoding="utf-8"))}
    out = []
    for p in json.loads((HERE / "personas_pref.json").read_text(encoding="utf-8")):
        out.append({**p, "profile": profiles[p["id"]]["profile"]})
    return out


def key(pid, posting_id):
    return hashlib.sha1(f"pref|{pid}|{posting_id}".encode()).hexdigest()[:12]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--score", action="store_true")
    a = ap.parse_args()
    ps = personas()
    con = details.connect()
    items = list_job_postings(con, since=AS_OF)
    engine = recommend.Recommender(con, items, None)
    by_id = {p["id"]: p for p in items}
    runs, pref_share = {}, {}
    for p in ps:
        b = engine.recommend(p["conditions"], p["profile"], K)
        q = engine.recommend(p["conditions"], p["profile"], K, preferences=p["preferences"])
        runs[p["id"]] = {"B": [x["id"] for x in b["items"]], "P": [x["id"] for x in q["items"]]}
        prefs = {k: set(v) for k, v in p["preferences"].items()}
        prefs = {k: prefs.get(k, set()) for k in ("categories", "employmentTypes", "companyTypes", "regions")}
        for system, result in (("B", b), ("P", q)):
            hits = 0
            for x in result["items"]:
                i = next(j for j, (post, pos) in enumerate(engine.pairs) if pos["id"] == x["recommendation"]["positions"][0]["id"])
                hits += bool(engine.preference_hits(i, prefs))
            pref_share.setdefault(system, []).append(hits / max(len(result["items"]), 1))
    a.out.mkdir(parents=True, exist_ok=True)
    if not a.score:
        rng = random.Random(20261028)
        pool = []
        for p in ps:
            ids = sorted({x for r in runs[p["id"]].values() for x in r})
            rng.shuffle(ids)
            for pid in ids:
                pool.append({"key": key(p["id"], pid),
                             "persona": {k: p[k] for k in ("id", "summary", "conditions", "preferences", "profile")},
                             "posting": summary(engine, by_id[pid])})
        (a.out / "pool.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in pool), encoding="utf-8")
        (a.out / "runs.json").write_text(json.dumps(runs, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"판정 쌍 {len(pool)}개")
        return
    judged = {}
    for line in (a.out / "judgments.jsonl").read_text(encoding="utf-8").split("\n"):
        if line.strip():
            r = json.loads(line)
            judged[r["key"]] = int(r["grade"])
    report = {}
    for system in ("B", "P"):
        ndcgs, p10, strong = [], [], []
        for p in ps:
            grades = [judged.get(key(p["id"], x), 0) for x in runs[p["id"]][system]]
            pool_grades = sorted((judged.get(key(p["id"], x), 0) for x in {y for r in runs[p["id"]].values() for y in r}),
                                 reverse=True)[:K]
            dcg = sum((2 ** g - 1) / math.log2(r + 2) for r, g in enumerate(grades))
            idcg = sum((2 ** g - 1) / math.log2(r + 2) for r, g in enumerate(pool_grades))
            ndcgs.append(dcg / idcg if idcg else 0.0)
            p10.append(sum(g >= 1 for g in grades) / K)
            strong.append(sum(g == 2 for g in grades) / K)
        report[system] = {"nDCG@10": round(statistics.mean(ndcgs), 3), "P@10": round(statistics.mean(p10), 3),
                          "grade2@10": round(statistics.mean(strong), 3),
                          "preference_match@10": round(statistics.mean(pref_share[system]), 3),
                          "per_persona_nDCG": [round(x, 2) for x in ndcgs]}
    (a.out / "score.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
