"""EXP-0040: 공고 직무 분류(R0 현재 규칙 / R1 보강 규칙 / R2 R1+임베딩 최근접)의 정확도.

COLLECTOR_DB_PATH=<DB> PYTHONPATH=. uv run python notebooks/recommend_eval/category_eval.py --sample DIR
COLLECTOR_DB_PATH=<DB> PYTHONPATH=. uv run python notebooks/recommend_eval/category_eval.py --score DIR
- --sample: 진행 중 직무에서 dev 표본(기본값으로 떨어진 직무, 시드 1, 40개)을 빼고 시드 20261028로 300개를 뽑는다.
  DIR/sample.jsonl(판정자용: 직무명·제목·회사·자격요건 앞부분, 분류 결과 없음)과 DIR/r0.json(현재 분류)을 쓴다.
- --score: DIR/labels.jsonl({"rowId", "category"})과 비교해 R0·R1·R2 정확도를 낸다. R1은 지금 코드의 규칙이다.
"""
import argparse
import json
import random
from collections import Counter
from datetime import date
from pathlib import Path

import numpy as np

from app import job_postings as J
from app import recommend, semantic
from collector import details

AS_OF = date(2026, 10, 27)
N = 300


def positions(con):
    items = J.list_job_postings(con, since=AS_OF)
    return [(it, p) for it in items for p in it["positions"]]


def is_default(name):
    return not any(pt.search(name or "") for _, pt in J.CATEGORY_PATTERNS)


def rule_category(con, p):
    """지금 코드의 규칙을 서비스와 같은 입력(공고 행 제목 + 원문 힌트)에 적용한다.
    (앞에서부터 처음 맞는 분야 = R1, 서비스 category_of = R3, 규칙 적중 여부)"""
    title, raw_text = con.execute("SELECT title, raw FROM postings WHERE id = ?", (p["rowId"],)).fetchone()
    raw = J._raw(raw_text)
    text = f"{title or ''} {J.category_hints(raw)}"
    first = next((name for name, pt in J.CATEGORY_PATTERNS if pt.search(text)), None)
    return first or J.DEFAULT_CATEGORY, J.category_of(title, raw), first is not None


def clue_counts(sentences):
    """요건 문장마다 분야 규칙이 맞는 분야를 한 번씩 센다 (EXP-0042)."""
    counts = Counter()
    for sentence in sentences:
        for name, pt in J.CATEGORY_PATTERNS:
            if pt.search(sentence):
                counts[name] += 1
    return counts


def analysis_adjust(r3, hit, sentences):
    """R4a: R3가 기본값(단서 없음)일 때만 요건 단서 최다 분야. R4b: R3가 기본값·경영·사무·IT이고
    다른 분야 단서가 2번 이상이며 R3 분야보다 많으면 바꾼다."""
    counts = clue_counts(sentences)
    top = counts.most_common(1)
    r4a = (J.category_from_sentences(sentences) or r3) if not hit else r3  # 서비스(recommend)와 같은 함수
    r4b = r3
    if (not hit or r3 in ("경영·사무", "IT·인터넷")) and top:
        name, n = top[0]
        if name != r3 and n >= 2 and n > counts.get(r3, 0):
            r4b = name
    return r4a, r4b


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", type=Path)
    ap.add_argument("--score", type=Path)
    ap.add_argument("--min-sim", type=float, default=0.35, help="R2: 이보다 덜 비슷하면 기본값 유지")
    ap.add_argument("--seed", type=int, default=20261028)
    ap.add_argument("--exclude", type=Path, nargs="*", default=[], help="이전 시험 표본(sample.jsonl) — 겹치지 않게 뺀다")
    a = ap.parse_args()
    con = details.connect()
    pos = positions(con)
    if a.sample:
        dev = random.Random(1).sample([p["name"] for _, p in pos if p["category"] == "경영·사무" and is_default(p["name"])], 40)
        used = {json.loads(x)["rowId"] for f in a.exclude for x in f.read_text(encoding="utf-8").split("\n") if x.strip()}
        pool = [(it, p) for it, p in pos if p["name"] not in set(dev) and p["rowId"] not in used]
        pick = random.Random(a.seed).sample(pool, N)
        facts, _ = recommend.load_facts(con, [p["rowId"] for _, p in pick])
        rows = [{"rowId": p["rowId"], "name": p["name"], "title": it["title"], "company": it["companyName"],
                 "requirements": (facts.get(p["rowId"]) or {}).get("requirements", [])[:4]} for it, p in pick]
        a.sample.mkdir(parents=True, exist_ok=True)
        (a.sample / "sample.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
        (a.sample / "r0.json").write_text(json.dumps({p["rowId"]: p["category"] for _, p in pick}, ensure_ascii=False),
                                          encoding="utf-8")
        print(f"표본 {len(rows)}개, 그중 R0 기본값 {sum(is_default(p['name']) and p['category'] == '경영·사무' for _, p in pick)}개")
        return
    labels = {}
    for line in (a.score / "labels.jsonl").read_text(encoding="utf-8").split("\n"):
        if line.strip():
            r = json.loads(line)
            labels[int(r["rowId"])] = r["category"]
    r0 = {int(k): v for k, v in json.loads((a.score / "r0.json").read_text(encoding="utf-8")).items()}
    by_row = {p["rowId"]: (it, p) for it, p in pos}
    # R2: 규칙에 걸린 진행 중 직무 전체로 분야별 중심 벡터를 만든다(약한 정답)
    texts, cats, hit_rows = [], [], []
    facts, _ = recommend.load_facts(con, list(labels))
    for it, p in pos:
        cat, _, hit = rule_category(con, p)
        if hit:
            texts.append(f"{p['name']} {it['title']}")
            cats.append(cat)
            hit_rows.append(p["rowId"])
    vecs = semantic.embed(texts)
    names = sorted(set(cats))
    centers = np.stack([vecs[[i for i, c in enumerate(cats) if c == n]].mean(axis=0) for n in names])
    centers /= np.linalg.norm(centers, axis=1, keepdims=True)
    report, rows = {}, []
    for rid, gold in labels.items():
        it, p = by_row[rid]
        r1, r3, hit = rule_category(con, p)
        if hit:
            r2 = r1
        else:
            sims = centers @ semantic.embed([f"{p['name']} {it['title']}"])[0]
            r2 = names[int(sims.argmax())] if sims.max() >= a.min_sim else J.DEFAULT_CATEGORY
        f = facts.get(rid) or {}
        r4a, r4b = analysis_adjust(r3, hit, f.get("requirements", []) + f.get("preferred", []))
        rows.append({"rowId": rid, "gold": gold, "R0": r0[rid], "R1": r1, "R2": r2, "R3": r3, "R4a": r4a, "R4b": r4b,
                     "analyzed": bool(f),
                     "r0_default": r0[rid] == "경영·사무" and is_default(p["name"])})
    for system in ("R0", "R1", "R2", "R3", "R4a", "R4b"):
        ok = [r[system] == r["gold"] for r in rows]
        sub = [r[system] == r["gold"] for r in rows if r["r0_default"]]
        report[system] = {"accuracy": round(sum(ok) / len(ok), 3), "n": len(ok),
                          "accuracy_on_r0_default": round(sum(sub) / max(len(sub), 1), 3), "n_r0_default": len(sub),
                          "predicted_default_share": round(sum(r[system] == J.DEFAULT_CATEGORY for r in rows) / len(rows), 3)}
    for system in ("R1", "R3", "R4b"):
        report[f"confusion_{system}_top"] = Counter(f"{r['gold']}→{r[system]}" for r in rows
                                                    if r["gold"] != r[system]).most_common(12)
        report[f"wrong_to_IT_{system}"] = sum(r[system] == "IT·인터넷" != r["gold"] for r in rows)
    report["rule_hit_positions"] = len(hit_rows)
    (a.score / "score.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    (a.score / "rows.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
