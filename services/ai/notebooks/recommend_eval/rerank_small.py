"""EXP-0178: 증류한 작은 리랭커(EXP-0037, 크로스 인코더)로 사이트 후보의 순위 점수를 매긴다 (GPU 서버, Device0).

  CUDA_VISIBLE_DEVICES=<Device0> python rerank_small.py --candidates candidates.jsonl --model ckpt/rerank-bge --out rerank_bge.jsonl
- 입력: rerank_site_collect.py 출력(질의별 seeker·items[].posting). 서버가 8B에 주는 것과 같은 글이다.
- 출력 한 줄: {"qid", "scores": [{"score": 0~10 실수}, ...후보 순서]} (rerank_offline.py와 같은 모양이라 rerank_score.py로 평가한다)
- 속도: 전체 쌍을 길이순으로 묶어 한 번에 넣는다(여러 명이 동시에 누른 상황). --repeat로 반복해 잰다.
- 출력에는 점수·시간만 남긴다.
"""
import argparse
import json
import time
from pathlib import Path


class Scorer:
    """(구직자 글, 공고 요약) 쌍 → 0~10 점수. 길이 한도를 넘으면 긴 쪽부터 자른다."""

    def __init__(self, path, max_length=512, batch=128, truncation="longest_first"):
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        self.torch, self.max_length, self.batch, self.truncation = torch, max_length, batch, truncation
        self.tok = AutoTokenizer.from_pretrained(path)
        self.model = AutoModelForSequenceClassification.from_pretrained(path, num_labels=1, torch_dtype=torch.bfloat16)
        self.model = self.model.to("cuda").eval()

    def score(self, pairs):
        torch = self.torch
        enc = self.tok([q for q, _ in pairs], [d for _, d in pairs], truncation=self.truncation, max_length=self.max_length)
        order = sorted(range(len(pairs)), key=lambda i: len(enc["input_ids"][i]))   # 길이가 비슷한 쌍끼리 묶어 채움 낭비를 줄인다
        out = [0.0] * len(pairs)
        with torch.inference_mode():
            for at in range(0, len(order), self.batch):
                part = order[at:at + self.batch]
                batch = self.tok.pad({"input_ids": [enc["input_ids"][i] for i in part],
                                      "attention_mask": [enc["attention_mask"][i] for i in part]}, return_tensors="pt").to("cuda")
                logits = self.model(**batch).logits.squeeze(-1).float()
                for i, value in zip(part, torch.sigmoid(logits).tolist()):
                    out[i] = round(value * 10, 3)
        return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", type=Path, required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--max-length", type=int, default=512)
    ap.add_argument("--batch", type=int, default=128)
    ap.add_argument("--repeat", type=int, default=3)
    ap.add_argument("--truncation", default="longest_first", help="EXP-0037 체크포인트(형식 맞추기 전)는 only_second로 학습했다")
    a = ap.parse_args()
    rows = [json.loads(line) for line in a.candidates.read_text(encoding="utf-8").splitlines() if line.strip()]
    pairs = [(r["seeker"], it["posting"]) for r in rows for it in r["items"]]
    started = time.time()
    scorer = Scorer(a.model, a.max_length, a.batch, a.truncation)
    scorer.score(pairs[:8])   # 첫 호출 준비 시간은 재지 않는다
    print(f"[small] 준비 {time.time() - started:.1f}초", flush=True)
    for _ in range(a.repeat):
        started = time.time()
        scores = scorer.score(pairs)
        sec = time.time() - started
        print("[small]", json.dumps({"model": a.model, "pairs": len(pairs), "sec": round(sec, 2), "perSec": round(len(pairs) / sec),
                                    "maxLength": a.max_length, "batch": a.batch}), flush=True)
    started = time.time()
    scorer.score(pairs[:30])   # 한 명이 누른 경우
    print("[small] 한 명(30쌍)", round(time.time() - started, 3), "초", flush=True)
    at = 0
    with a.out.open("w", encoding="utf-8") as f:
        for r in rows:
            n = len(r["items"])
            f.write(json.dumps({"qid": r["qid"], "scores": [{"score": s} for s in scores[at:at + n]]}) + "\n")
            at += n
    print("[small] DONE", flush=True)


if __name__ == "__main__":
    main()
