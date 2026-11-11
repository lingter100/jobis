"""EXP-0177: 순위는 작은 리랭커, 판단·근거는 8B가 쓸 때 문장이 점수와 어긋나지 않는지 본다 (GPU 서버, Device0).

  CUDA_VISIBLE_DEVICES=<Device0> python explain_check.py --candidates candidates.jsonl --scores rerank_bge.jsonl
- 질의마다 리랭커 점수 상위 top개 공고의 판단·근거를 8B로 쓴다. 두 방식을 비교한다.
  free: 점수를 알려 주지 않는다(8B가 스스로 점수를 다시 매기고 그에 맞는 문장을 쓴다).
  given: 화면에 보일 점수를 알려 준다(작업자의 explain_messages).
- 지표: 근거가 공고 요약에 글자 그대로 있는 비율(화면에 보여 줄 수 있는 설명), 8B가 적은 점수와 화면 점수의 차이.
  차이가 3점 이상이면 "적합도 8점인데 문장은 안 맞는다고 쓰는" 식으로 어긋날 수 있다고 본다.
- 출력에는 건수·비율·시간만 남긴다.
"""
import argparse
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "scripts"), str(HERE.parents[1] / "app")]
from nl_query_worker import Model, explain_targets  # noqa: E402
from rerank import _verified  # noqa: E402  (GPU 서버: 같은 폴더의 rerank.py, 저장소: app/rerank.py)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", type=Path, required=True)
    ap.add_argument("--scores", type=Path, required=True)
    ap.add_argument("--model", default="Qwen/Qwen3-VL-8B-Instruct")
    ap.add_argument("--gpu-mem", type=float, default=0.25)
    ap.add_argument("--top", type=int, default=10)
    a = ap.parse_args()
    rows = [json.loads(line) for line in a.candidates.read_text(encoding="utf-8").splitlines() if line.strip()]
    scored = {r["qid"]: [s["score"] for s in r["scores"]] for r in
              (json.loads(line) for line in a.scores.read_text(encoding="utf-8").splitlines() if line.strip())}
    requests = []
    for row in rows:
        scores = scored.get(row["qid"]) or []
        if not row["items"] or len(scores) != len(row["items"]):
            continue
        picked = explain_targets(scores, [len(scores)], a.top)
        requests.append((row["seeker"], [row["items"][i]["posting"] for i in picked], [scores[i] for i in picked]))
    total = sum(len(p) for _, p, _ in requests)
    model = Model(a.model, a.gpu_mem)
    model.explain_many([(requests[0][0], requests[0][1][:2], None)])
    for name, asked in (("free", [(s, p, None) for s, p, _ in requests]), ("given", requests)):
        started = time.time()
        written = model.explain_many(asked)
        sec = time.time() - started
        shown = diff = far = both = 0
        for (_, postings, given), outs in zip(requests, written):
            for text, score, out in zip(postings, given, outs):
                shown += _verified(out, text)[1] is not None
                if out["score"] is not None:
                    both += 1
                    diff += abs(out["score"] - score)
                    far += abs(out["score"] - score) >= 3
        print("[explain]", json.dumps({"mode": name, "users": len(requests), "postings": total, "sec": round(sec, 1),
                                      "perSec": round(total / sec, 1), "shownShare": round(shown / total, 3),
                                      "meanAbsDiff": round(diff / max(both, 1), 2), "diff3Share": round(far / max(both, 1), 3)}),
              flush=True)
    print("[explain] DONE", flush=True)


if __name__ == "__main__":
    main()
