"""EXP-0022 채점: 자격요건·우대사항·자소서 문항을 검수 정답(gold_req)과 비교한다.

GOLD_DIR=gold_req MODEL_DIR=<라벨 파일 폴더> python score_req.py
- 자격요건·우대사항: 공고마다 모든 직무의 항목을 한 목록으로 모은다. 공백·기호를 지운 문자열이 같거나 한쪽이 다른 쪽을 포함하면
  (짧은 쪽 8자 이상) 일치. 정답·예측을 1:1로 짝지어 정밀도·재현율·F1(마이크로)을 낸다. 예측은 state=known 항목만 센다.
- 문항: 문항 수 일치율, 문항 텍스트 일치 F1(같은 규칙), 짝지어진 문항의 글자 수 제한 일치율.
"""
import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
GOLD_DIR = HERE / os.environ.get("GOLD_DIR", "gold_req")
MODEL_DIR = HERE / os.environ.get("MODEL_DIR", "model_outputs")
MIN_CONTAIN = 8
STRIP = re.compile(r"[\s\-·•○●◦▪■□※*,.:;()\[\]「」『』<>\"'/]+")


def key(text):
    return STRIP.sub("", str(text or "")).lower()


def same(a, b):
    if not a or not b:
        return False
    if a == b:
        return True
    short, long_ = (a, b) if len(a) <= len(b) else (b, a)
    return len(short) >= MIN_CONTAIN and short in long_


def match(gold, pred):
    """그리디 1:1 짝짓기. 일치 수."""
    used, hits = set(), 0
    for g in gold:
        for j, p in enumerate(pred):
            if j not in used and same(g, p):
                used.add(j)
                hits += 1
                break
    return hits


def load(path):
    rows = {}
    for line in Path(path).read_text(encoding="utf-8").split("\n"):
        if line.strip():
            r = json.loads(line)
            rows[str(r["id"])] = r
    return rows


def known(facts):
    return [key(f.get("value")) for f in facts or [] if f.get("state") == "known" and f.get("value")]


def prf(tp, n_gold, n_pred):
    p = tp / n_pred if n_pred else 0.0
    r = tp / n_gold if n_gold else 0.0
    return {"precision": round(p, 4), "recall": round(r, 4), "f1": round(2 * p * r / (p + r), 4) if p + r else 0.0,
            "gold": n_gold, "pred": n_pred, "tp": tp}


def score(gold, rows):
    acc = {"requirements": [0, 0, 0], "preferred": [0, 0, 0], "questions": [0, 0, 0]}
    q_count_ok = q_len_ok = q_len_n = failed = 0
    for i, g in gold.items():
        r = rows.get(i)
        label = r.get("label") if r and r.get("status") == "ok" else None
        failed += label is None
        jobs = (label or {}).get("jobs") or []
        for field in ("requirements", "preferred"):
            gk = [key(x) for x in g.get(field) or [] if key(x)]
            pk = [x for j in jobs for x in known(j.get(field))]
            a = acc[field]
            a[0] += match(gk, pk)
            a[1] += len(gk)
            a[2] += len(pk)
        gq = g.get("questions") or []
        pq = [q for q in ((label or {}).get("questions") or {}).get("items") or []
              if (q.get("text") or {}).get("state") == "known"]
        q_count_ok += len(gq) == len(pq)
        used = set()
        for gi in gq:
            for j, q in enumerate(pq):
                if j not in used and same(key(gi.get("text")), key(q["text"].get("value"))):
                    used.add(j)
                    acc["questions"][0] += 1
                    q_len_n += 1
                    ml = q.get("max_length") or {}
                    pred_len = ml.get("value") if ml.get("state") == "known" else None
                    q_len_ok += (gi.get("max_length") or None) == (pred_len or None)
                    break
        acc["questions"][1] += len(gq)
        acc["questions"][2] += len(pq)
    out = {f: prf(*v) for f, v in acc.items()}
    out["questions"]["count_match"] = round(q_count_ok / max(len(gold), 1), 4)
    out["questions"]["max_length_match"] = round(q_len_ok / q_len_n, 4) if q_len_n else None
    out["failed"] = failed
    return out


def main():
    gold = {}
    for p in sorted(GOLD_DIR.glob("req_[A-F].jsonl")):
        gold.update(load(p))
    if not gold:
        sys.exit(f"{GOLD_DIR}에 req_*.jsonl이 없다")
    report = {"gold_items": len(gold),
              "gold_with": {f: sum(bool(g.get(f)) for g in gold.values()) for f in ("requirements", "preferred", "questions")},
              "models": {p.stem: score(gold, load(p)) for p in sorted(MODEL_DIR.glob("*.jsonl"))}}
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
