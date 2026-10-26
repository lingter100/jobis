"""EXP-0008 채점: 검수 정답(gold_*.jsonl) 대비 모델 라벨의 항목별 엄격·너그러운 정확도와 32B-학생 불일치 분류."""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import compare_labels as CL  # noqa: E402

import os  # noqa: E402
GOLD_DIR = HERE / os.environ.get("GOLD_DIR", "gold_v1")  # 검수 정답 폴더 (gold_v1, gold_v2)
MODEL_DIR = HERE / os.environ.get("MODEL_DIR", "model_outputs")
SAMPLE = HERE / os.environ.get("SAMPLE", "gold_v1/raw/sample.jsonl")  # 표본 목록 (v1·v2 같음, v3는 gold_v3/raw)
FIELDS = CL.FIELDS


def gfact(node):
    if not isinstance(node, dict):
        return ("missing", None)
    return (node.get("state"), CL.norm(node.get("value")) if node.get("state") == "known" else None)


def gold_fields(g):
    out = {"title": gfact(g.get("title")), "company_name": gfact(g.get("company_name")),
           "start.raw": gfact(g.get("start_raw")), "end.raw": gfact(g.get("end_raw")),
           "end.precision": ("known", g.get("end_precision")), "application_url": gfact(g.get("application_url")),
           "jobs.count": ("known", len(g.get("jobs") or []))}
    for key in ("name", "career_level", "employment_type", "location"):
        out[f"jobs.{key}"] = ("known", tuple(sorted(str(gfact(j.get(key))[1]) for j in g.get("jobs") or [])))
    return out


def lenient(ref, pred):
    if CL.same(ref, pred):
        return True
    if ref[0] != "known" or pred[0] != "known":
        return False
    a, b = ref[1], pred[1]
    if isinstance(a, tuple):
        return len(a) == len(b) and all(x in y or y in x for x, y in zip(a, b))
    if isinstance(a, str) and isinstance(b, str) and a and b:
        return a in b or b in a
    return False


def load(path):
    return {r["id"]: r for r in (json.loads(l) for l in path.read_text(encoding="utf-8").split("\n") if l.strip())}


def main():
    gold = {}
    for p in sorted(GOLD_DIR.glob("gold_[A-F].jsonl")):
        gold.update(load(p))
    sample = load(SAMPLE)
    mode = {i: m["mode"] for i, m in sample.items()}
    models = {p.stem: load(p) for p in sorted(MODEL_DIR.glob("*.jsonl"))}
    report = {"gold_items": len(gold), "by_mode_items": dict(Counter(mode[i] for i in gold)), "models": {}}
    gf = {i: gold_fields(g) for i, g in gold.items()}

    for name, rows in models.items():
        strict, loose = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
        by_mode = defaultdict(lambda: [0, 0])
        failed = 0
        for i, g in gf.items():
            r = rows.get(i)
            pf = CL.fields(r["label"]) if r and r.get("status") == "ok" and r.get("label") else None
            failed += pf is None
            for f in FIELDS:
                ok = bool(pf) and CL.same(g[f], pf[f])
                lok = bool(pf) and lenient(g[f], pf[f])
                strict[f][0] += ok; strict[f][1] += 1
                loose[f][0] += lok; loose[f][1] += 1
                by_mode[mode[i]][0] += ok; by_mode[mode[i]][1] += 1
        tot = lambda d: round(sum(v[0] for v in d.values()) / max(sum(v[1] for v in d.values()), 1), 4)  # noqa: E731
        report["models"][name] = {
            "strict": tot(strict), "lenient": tot(loose), "failed": failed,
            "strict_by_mode": {k: round(v[0] / v[1], 4) for k, v in by_mode.items()},
            "strict_by_field": {f: round(v[0] / v[1], 3) for f, v in strict.items()},
            "lenient_by_field": {f: round(v[0] / v[1], 3) for f, v in loose.items()},
        }

    # 32B와 학생이 다른 항목을 정답 기준으로 분류
    for student in ("4b-e2", "8b-e2"):
        if "32b" not in models or student not in models:
            continue
        cats = Counter()
        for i, g in gf.items():
            t, s = models["32b"].get(i), models[student].get(i)
            if not (t and s and t.get("label") and s.get("label")):
                continue
            tf, sf = CL.fields(t["label"]), CL.fields(s["label"])
            for f in FIELDS:
                if CL.same(tf[f], sf[f]):
                    continue
                tok, sok = CL.same(g[f], tf[f]), CL.same(g[f], sf[f])
                tl, sl = lenient(g[f], tf[f]), lenient(g[f], sf[f])
                cats["32b_only" if tok and not sok else "student_only" if sok and not tok
                     else "both_lenient_ok" if tl and sl else "both_wrong"] += 1
        report[f"disagreement_32b_vs_{student}"] = dict(cats)

    # 작성자 간 일치율
    ov_path = GOLD_DIR / "gold_overlap.jsonl"
    if ov_path.exists():
        ov = load(ov_path)
        agree = defaultdict(lambda: [0, 0])
        for i, g2 in ov.items():
            if i not in gf:
                continue
            f2 = gold_fields(g2)
            for f in FIELDS:
                agree[f][0] += CL.same(gf[i][f], f2[f]); agree[f][1] += 1
        report["inter_annotator"] = {"items": len(ov), "overall": round(sum(v[0] for v in agree.values()) / max(sum(v[1] for v in agree.values()), 1), 4),
                                     "by_field": {f: round(v[0] / v[1], 3) for f, v in agree.items()}}
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
