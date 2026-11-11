"""EXP-0177: GPU가 여러 명의 AI 정밀 추천을 한꺼번에 받으면 몇 초에 끝내는지 잰다 (GPU 서버, Device0).

  CUDA_VISIBLE_DEVICES=<Device0> python rerank_capacity.py --candidates candidates.jsonl --gpu-mem 0.25
- 개발 서버를 거치지 않고 상주 작업자와 같은 함수(nl_query_worker.Model)로 직접 잰다.
- 입력: rerank_site_collect.py 출력(질의별 seeker·items[].posting). 질의 하나를 사용자 한 명으로 본다.
- 순위: 요청 전체를 chunk건씩 차례로 넣고(작업자가 한 번에 가져가는 일감 수), 묶음이 끝난 시각을 그 묶음 사용자의 대기 시간으로 본다.
- 설명: 요청마다 점수 상위 top개 공고의 판단·근거를 끝까지 생성한다.
- 출력에는 시간·건수만 남긴다(구직자 글·공고·모델 출력은 남기지 않는다).
"""
import argparse
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "scripts")]  # GPU 서버에서는 같은 폴더, 저장소에서는 scripts/
from nl_query_worker import Model, explain_targets, rerank_messages  # noqa: E402


def waits(model, requests, chunk):
    """chunk건씩 차례로 점수를 매긴다 → (사용자별 대기 시간, 점수)."""
    started, done, scores = time.time(), [], []
    for at in range(0, len(requests), chunk):
        part = requests[at:at + chunk]
        got = model.rerank_many([(seeker, postings, 0) for seeker, postings in part])
        done += [time.time() - started] * len(part)
        scores += [[s["score"] for s in one] for one in got]
    return done, scores


def summary(values):
    values = sorted(values)
    return {"p50": round(values[len(values) // 2], 2), "p95": round(values[int(len(values) * 0.95) - 1], 2),
            "max": round(values[-1], 2)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", type=Path, required=True)
    ap.add_argument("--model", default="Qwen/Qwen3-VL-8B-Instruct")
    ap.add_argument("--gpu-mem", type=float, default=0.25)
    ap.add_argument("--chunks", default="100,16,32,50,100")
    ap.add_argument("--top", type=int, default=10)
    a = ap.parse_args()
    rows = [json.loads(line) for line in a.candidates.read_text(encoding="utf-8").splitlines() if line.strip()]
    requests = [(r["seeker"], [it["posting"] for it in r["items"]]) for r in rows if r["items"]]
    total = sum(len(p) for _, p in requests)
    model = Model(a.model, a.gpu_mem)
    tokenizer = model.llm.get_tokenizer()
    sample = [rerank_messages(s, p) for s, ps in requests[:10] for p in ps]
    tokens = [len(tokenizer.apply_chat_template(m, tokenize=True, add_generation_prompt=True)) for m in sample]
    print("[capacity] 요청", len(requests), "후보", total, "입력 토큰 평균", round(sum(tokens) / len(tokens)),
          "최대", max(tokens), flush=True)
    model.rerank_many([(requests[0][0], requests[0][1][:2], 0)])  # 첫 호출 준비 시간은 재지 않는다
    scores = None
    for chunk in [int(c) for c in a.chunks.split(",")]:
        done, scores = waits(model, requests, chunk)
        print("[capacity] 순위", json.dumps({"chunk": chunk, "users": len(requests), "candidates": total,
                                            "total": round(done[-1], 2), "perSec": round(total / done[-1]),
                                            "unread": sum(s is None for one in scores for s in one),
                                            **summary(done)}), flush=True)
    # 설명: 요청마다 점수 상위 top개
    picked = []
    for (seeker, postings), one in zip(requests, scores):
        picked.append((seeker, [postings[i] for i in explain_targets(one, [len(one)], a.top)]))
    count = sum(len(p) for _, p in picked)
    for chunk in (len(picked), 16):
        started = time.time()
        for at in range(0, len(picked), chunk):
            model.explain_many(picked[at:at + chunk])
        sec = time.time() - started
        print("[capacity] 설명", json.dumps({"chunk": chunk, "users": len(picked), "postings": count,
                                            "total": round(sec, 2), "perSec": round(count / sec, 1)}), flush=True)
    print("[capacity] DONE", flush=True)


if __name__ == "__main__":
    main()
