"""자연어 추천 질의 해석 평가 (EXP-0165). 평가 문장·정답은 Git 밖에 둔다.

  # GPU: 모델 프롬프트별 예측 (vLLM 한 번 로드)
  python nl_query_eval.py predict --data nl_eval_v1.jsonl --out preds.jsonl --prompts v1 v2
  # 로컬(services/ai): 규칙 해석·혼합을 더해 채점
  python scripts/nl_query_eval.py score --data nl_eval_v1.jsonl --preds preds.jsonl

정답 행: {"id", "text", "gold": {조건 4칸}, "alt": {칸: [값]}}. alt 값은 예측해도 맞음·틀림 어느 쪽으로도 세지 않는다
(문장만으로 둘 다 타당한 값). 지표는 칸별 micro P/R/F1, 문장 완전 일치율, 정답에 없는 IT·인터넷 예측 수.
"""
import argparse
import json
import sys
import time
from pathlib import Path

FIELDS = ("categories", "employmentTypes", "companyTypes", "regions")


def lines(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def predict(a):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import nl_query_worker as worker

    model = worker.Model(a.model, a.gpu_mem)
    rows = lines(a.data)
    with open(a.out, "w", encoding="utf-8") as f:
        for prompt in a.prompts:
            model.parse_many(["준비"], prompt=prompt)  # 첫 호출의 그래프 준비 시간을 지연에서 뺀다
            for row in rows:
                t0 = time.time()
                parsed = model.parse(row["text"], prompt=prompt)
                f.write(json.dumps({"id": row["id"], "system": f"model-{prompt}", "conditions": parsed["conditions"],
                                    "skills": parsed["profile"]["skills"], "sec": round(time.time() - t0, 3)},
                                   ensure_ascii=False) + "\n")
    print("done", a.out)


def hybrid(model, rule):
    """모델 값을 쓰고, 모델이 비운 칸만 규칙 값으로 채운다."""
    return {k: model.get(k) or rule.get(k) or [] for k in FIELDS}


def rule_first(model, rule):
    """규칙 값을 쓰고, 규칙이 비운 칸만 모델 값으로 채운다 (EXP-0165 사후 후보)."""
    return {k: rule.get(k) or model.get(k) or [] for k in FIELDS}


def score_system(rows, preds):
    tp = {k: 0 for k in FIELDS}
    fp = dict(tp)
    fn = dict(tp)
    exact, it_bias = 0, 0
    for row in rows:
        pred, gold, alt = preds[row["id"]], row["gold"], row.get("alt", {})
        ok = True
        for k in FIELDS:
            p = set(pred.get(k) or []) - set(alt.get(k, []))
            g = set(gold[k])
            tp[k] += len(p & g)
            fp[k] += len(p - g)
            fn[k] += len(g - p)
            ok &= p == g
        exact += ok
        it_bias += "IT·인터넷" in (set(pred.get("categories") or []) - set(gold["categories"]) - set(alt.get("categories", [])))
    out = {}
    for k in [*FIELDS, "all"]:
        t, f_p, f_n = (sum(d.values()) for d in (tp, fp, fn)) if k == "all" else (tp[k], fp[k], fn[k])
        prec = t / (t + f_p) if t + f_p else 1.0
        rec = t / (t + f_n) if t + f_n else 1.0
        out[k] = {"P": round(prec, 3), "R": round(rec, 3), "F1": round(2 * prec * rec / (prec + rec), 3) if prec + rec else 0.0}
    out["exact"] = f"{exact}/{len(rows)}"
    out["it_bias"] = it_bias
    return out


def score(a):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from app.nl_query import parse

    rows = lines(a.data)
    systems = {"rule": {r["id"]: parse(r["text"])["conditions"] for r in rows}}
    secs = {}
    for p in lines(a.preds):
        systems.setdefault(p["system"], {})[p["id"]] = p["conditions"]
        secs.setdefault(p["system"], []).append(p["sec"])
    for name in [s for s in systems if s.startswith("model-")]:
        systems["hybrid-" + name[6:]] = {i: hybrid(c, systems["rule"][i]) for i, c in systems[name].items()}
        systems["rulefirst-" + name[6:]] = {i: rule_first(c, systems["rule"][i]) for i, c in systems[name].items()}
    result = {}
    for name, preds in systems.items():
        result[name] = score_system(rows, preds)
        if name in secs:
            xs = sorted(secs[name])
            result[name]["sec_p50"], result[name]["sec_max"] = xs[len(xs) // 2], xs[-1]
    print(json.dumps(result, ensure_ascii=False, indent=1))
    if a.errors:
        for name in a.errors:
            for row in rows:
                pred = systems[name][row["id"]]
                diff = {k: {"pred": pred.get(k), "gold": row["gold"][k]} for k in FIELDS
                        if set(pred.get(k) or []) - set(row.get("alt", {}).get(k, [])) != set(row["gold"][k])}
                if diff:
                    print(name, row["id"], json.dumps(diff, ensure_ascii=False))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("predict")
    p.add_argument("--data", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--prompts", nargs="+", default=["v1", "v2"])
    p.add_argument("--model", default="Qwen/Qwen3-VL-8B-Instruct")
    p.add_argument("--gpu-mem", type=float, default=0.22)
    s = sub.add_parser("score")
    s.add_argument("--data", required=True)
    s.add_argument("--preds", required=True)
    s.add_argument("--errors", nargs="*", help="이 시스템의 틀린 문장을 출력")
    a = ap.parse_args()
    predict(a) if a.cmd == "predict" else score(a)


if __name__ == "__main__":
    main()
