"""EXP-0037: 리랭커 하나가 후보 30개를 CPU에서 재순위하는 시간을 잰다.

uv run --with torch --with transformers python cpu_latency.py --model <체크포인트 폴더> --candidates candidates.jsonl
- 평가 후보(페르소나 12명 × 30개)를 페르소나 단위로 20회 재순위하고 p50·p95(초)를 낸다. 첫 1회는 예열로 뺀다.
- 스레드 수는 기본값(torch.get_num_threads()). 로컬 PC 기준이며 EC2 CPU는 다를 수 있다.
"""
import argparse
import json
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train_reranker import doc_text, load, query_text


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--candidates", type=Path, required=True)
    ap.add_argument("--repeat", type=int, default=20)
    ap.add_argument("--max-length", type=int, default=512)
    ap.add_argument("--int8", action="store_true", help="torch 동적 양자화(Linear int8)로 잰다")
    a = ap.parse_args()
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer
    tok = AutoTokenizer.from_pretrained(a.model)
    model = AutoModelForSequenceClassification.from_pretrained(a.model, num_labels=1).eval()
    if a.int8:
        model = torch.ao.quantization.quantize_dynamic(model, {torch.nn.Linear}, dtype=torch.qint8)
    groups = {}
    for r in load(a.candidates):
        groups.setdefault(r["persona"]["id"], []).append(r)
    batches = list(groups.values())
    times = []
    with torch.inference_mode():
        for n in range(a.repeat + 1):
            batch = batches[n % len(batches)]
            t0 = time.perf_counter()
            enc = tok([query_text(r["persona"]) for r in batch], [doc_text(r["posting"]) for r in batch],
                      truncation="only_second", max_length=a.max_length, padding=True, return_tensors="pt")
            model(**enc)
            if n:
                times.append(time.perf_counter() - t0)
    times.sort()
    size = sum(p.numel() for p in model.parameters())
    print(json.dumps({"model": a.model, "max_length": a.max_length, "int8": a.int8, "params_m": round(size / 1e6, 1), "threads": torch.get_num_threads(),
                      "pairs_per_call": len(batches[0]), "p50_s": round(statistics.median(times), 3),
                      "p95_s": round(times[int(0.95 * len(times)) - 1], 3)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
