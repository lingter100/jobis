"""EXP-0170 집계: B(사이트 순서)·R1(핵심어 묶음 유지 + 8B 점수)·R2(8B 점수만)의 nDCG@10·P@10.

  uv run python notebooks/recommend_eval/rerank_score.py --candidates candidates.jsonl --rerank rerank_8b.jsonl \
      --judge judge_32b.jsonl --out score.json [--sample-out sample.jsonl --sample-grades sample_grades.jsonl]
- nDCG@10: 이득 2^등급-1, 이상적 순위는 질의별 후보 전체(판정 완료)의 등급순. 이상적 DCG가 0인 질의(모두 0등급)는 평균에서 뺀다.
- P@10: 상위 10개 중 등급 2 이상 비율.
- H1: R1 평균 nDCG@10 - B >= 0.05, H2: R1이 B보다 0.10 넘게 떨어지는 질의 비율 <= 15% (실행 전 기준)
- --sample-out: 무작위 100쌍(시드 20261109)을 출처·등급 없이 내보낸다(별도 판정자의 편향 확인용).
- --sample-grades: 그 판정({"key", "grade"})을 받아 32B 판정과의 일치율을 계산한다.
"""
import argparse
import json
import math
import random
from pathlib import Path

SEED = 20261109


def load(path):
    return [json.loads(line) for line in Path(path).read_text(encoding="utf-8").splitlines() if line.strip()]


def dcg(grades):
    return sum((2 ** g - 1) / math.log2(rank + 2) for rank, g in enumerate(grades))


def ndcg(order, grades, k=10):
    ideal = dcg(sorted(grades, reverse=True)[:k])
    return None if ideal == 0 else dcg([grades[i] for i in order[:k]]) / ideal


def p_at(order, grades, k=10):
    top = order[:k]
    return sum(grades[i] >= 2 for i in top) / len(top) if top else None


def orders(row, scores):
    n = len(row["items"])
    s = [(x.get("score") if x.get("score") is not None else -1) for x in scores] if len(scores) == n else [-1] * n
    kw = [it["keywordMatched"] for it in row["items"]]
    return {"B": list(range(n)),
            "R1": sorted(range(n), key=lambda i: (not kw[i], -s[i], i)),
            "R2": sorted(range(n), key=lambda i: (-s[i], i))}


def mean(values):
    values = [v for v in values if v is not None]
    return round(sum(values) / len(values), 4) if values else None


def _ranks(values):
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for k in range(i, j + 1):
            ranks[order[k]] = (i + j) / 2   # 같은 값은 평균 순위
        i = j + 1
    return ranks


def spearman(xs, ys):
    if len(xs) < 3:
        return None
    rx, ry = _ranks(xs), _ranks(ys)
    mx, my = sum(rx) / len(rx), sum(ry) / len(ry)
    cov = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    var = math.sqrt(sum((a - mx) ** 2 for a in rx) * sum((b - my) ** 2 for b in ry))
    return round(cov / var, 3) if var else None


def bootstrap(diffs, rounds=2000):
    rng = random.Random(SEED)
    means = sorted(sum(rng.choice(diffs) for _ in diffs) / len(diffs) for _ in range(rounds))
    return [round(means[int(rounds * 0.025)], 4), round(means[int(rounds * 0.975)], 4)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", required=True)
    ap.add_argument("--rerank", required=True)
    ap.add_argument("--judge", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--sample-out")
    ap.add_argument("--sample-grades")
    a = ap.parse_args()
    rows = load(a.candidates)
    reranked = {r["qid"]: r for r in load(a.rerank)}
    judged = {(j["qid"], j["id"]): j["grade"] for j in load(a.judge)}
    per_query, missing = [], 0
    for row in rows:
        if not row["items"]:
            per_query.append({"qid": row["qid"], "candidates": 0})
            continue
        grades = []
        for it in row["items"]:
            g = judged.get((row["qid"], it["id"]))
            missing += g is None
            grades.append(g or 0)
        scored = reranked.get(row["qid"], {}).get("scores", [])
        result = {"qid": row["qid"], "candidates": len(grades), "keywordRestricted": (row.get("counts") or {}).get("keywordRestricted"),
                  "parseSource": row["parse"]["source"], "sec": reranked.get(row["qid"], {}).get("sec"),
                  "scoredShare": round(sum(x.get("score") is not None for x in scored) / len(grades), 3)}
        for name, order in orders(row, scored).items():
            result[f"ndcg_{name}"] = ndcg(order, grades)
            result[f"p10_{name}"] = p_at(order, grades)
        per_query.append(result)
    valid = [q for q in per_query if q.get("ndcg_B") is not None]
    diffs = [q["ndcg_R1"] - q["ndcg_B"] for q in valid]
    summary = {"queries": len(rows), "withCandidates": sum(q["candidates"] > 0 for q in per_query),
               "ndcgDefined": len(valid), "missingJudgments": missing}
    for name in ("B", "R1", "R2"):
        summary[f"ndcg10_{name}"] = mean([q[f"ndcg_{name}"] for q in valid])
        summary[f"p10_{name}"] = mean([q[f"p10_{name}"] for q in valid])
    summary["R1_minus_B"] = round(sum(diffs) / len(diffs), 4) if diffs else None
    summary["R1_minus_B_ci95"] = bootstrap(diffs) if diffs else None
    summary["R1_worse_by_0.10_share"] = round(sum(d < -0.10 for d in diffs) / len(diffs), 4) if diffs else None
    summary["R1_better_share"] = round(sum(d > 0 for d in diffs) / len(diffs), 4) if diffs else None
    for prefix in ("nl_eval_v1", "nl_eval_v2_indirect"):
        part = [q for q in valid if q["qid"].startswith(prefix + ":")]
        summary[prefix] = {"n": len(part), **{f"ndcg10_{n}": mean([q[f"ndcg_{n}"] for q in part]) for n in ("B", "R1", "R2")}}
    secs = sorted(q["sec"] for q in per_query if q.get("sec") is not None and q["candidates"] > 0)
    if secs:
        summary["offline_sec_p50"], summary["offline_sec_p95"] = secs[len(secs) // 2], secs[int(len(secs) * 0.95) - 1]
    summary["H1"] = summary["R1_minus_B"] is not None and summary["R1_minus_B"] >= 0.05
    summary["H2"] = summary["R1_worse_by_0.10_share"] is not None and summary["R1_worse_by_0.10_share"] <= 0.15

    if a.sample_out:   # 출처·순위·등급 없이 무작위 100쌍
        pairs = [(row["qid"], row["text"], it) for row in rows for it in row["items"]]
        sample = random.Random(SEED).sample(pairs, min(100, len(pairs)))
        with open(a.sample_out, "w", encoding="utf-8") as f:
            for n, (qid, text, it) in enumerate(sample):
                f.write(json.dumps({"key": f"s{n:03d}", "qid": qid, "id": it["id"], "text": text, "posting": it["posting"]},
                                   ensure_ascii=False) + "\n")
    if a.sample_grades:
        keys = {r["key"]: (r["qid"], r["id"]) for r in load(a.sample_out)}
        other = {r["key"]: r["grade"] for r in load(a.sample_grades)}
        both = [(judged.get(keys[k]), g) for k, g in other.items() if k in keys and judged.get(keys[k]) is not None]
        # 같은 계열 편향 확인: 8B 재순위 점수가 32B 판정과만 유난히 잘 맞는지(별도 판정자와의 상관과 비교)
        score_of = {}
        for row in rows:
            for it, x in zip(row["items"], reranked.get(row["qid"], {}).get("scores", [])):
                score_of[(row["qid"], it["id"])] = x.get("score")
        triples = [(score_of.get(keys[k]), judged.get(keys[k]), g) for k, g in other.items()
                   if k in keys and judged.get(keys[k]) is not None and score_of.get(keys[k]) is not None]
        summary["agreement"] = {"pairs": len(both), "exact": round(sum(x == y for x, y in both) / len(both), 3),
                                "within1": round(sum(abs(x - y) <= 1 for x, y in both) / len(both), 3),
                                "mean32b": round(sum(x for x, _ in both) / len(both), 3),
                                "meanOther": round(sum(y for _, y in both) / len(both), 3),
                                "spearman_32b_other": spearman([x for x, _ in both], [y for _, y in both]),
                                "spearman_8b_32b": spearman([s for s, _, _ in triples], [j for _, j, _ in triples]),
                                "spearman_8b_other": spearman([s for s, _, _ in triples], [g for _, _, g in triples])}
    Path(a.out).write_text(json.dumps({"summary": summary, "perQuery": per_query}, ensure_ascii=False, indent=1),
                           encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
