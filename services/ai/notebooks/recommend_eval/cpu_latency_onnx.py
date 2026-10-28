"""EXP-0038: ONNX 리랭커의 CPU 재순위 시간과 점수 (onnxruntime + tokenizers만, 서비스와 같은 방식).

python cpu_latency_onnx.py --model <export_onnx 폴더> --candidates candidates.jsonl [--file model.int8.onnx] [--top 30]
- 페르소나 단위로 후보 상위 --top개를 한 번에 재순위하는 시간을 20회 재서 p50·p95를 낸다(첫 1회 예열 제외).
- --scores-out을 주면 평가 후보 전체 점수를 rerank_llm.py와 같은 형식({"key", "score"} 0~10)으로 쓴다.
"""
import argparse
import json
import statistics
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train_reranker import doc_text, load, query_text


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", type=Path, required=True)
    ap.add_argument("--candidates", type=Path, required=True)
    ap.add_argument("--file", default="model.int8.onnx")
    ap.add_argument("--max-length", type=int, default=256)
    ap.add_argument("--top", type=int, default=30)
    ap.add_argument("--repeat", type=int, default=20)
    ap.add_argument("--scores-out", type=Path)
    ap.add_argument("--threads", type=int, help="onnxruntime 연산 스레드 수 (기본: onnxruntime 기본값)")
    a = ap.parse_args()
    import onnxruntime as ort
    from tokenizers import Tokenizer
    tok = Tokenizer.from_file(str(a.model / "tokenizer.json"))
    tok.enable_truncation(max_length=a.max_length, strategy="only_second")
    tok.enable_padding()
    opts = ort.SessionOptions()
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    if a.threads:
        opts.intra_op_num_threads = a.threads
    sess = ort.InferenceSession(str(a.model / a.file), opts, providers=["CPUExecutionProvider"])
    inputs = {i.name for i in sess.get_inputs()}

    def score(batch):
        enc = tok.encode_batch([(query_text(r["persona"]), doc_text(r["posting"])) for r in batch])
        feed = {"input_ids": np.array([e.ids for e in enc], dtype=np.int64),
                "attention_mask": np.array([e.attention_mask for e in enc], dtype=np.int64)}
        if "token_type_ids" in inputs:
            feed["token_type_ids"] = np.array([e.type_ids for e in enc], dtype=np.int64)
        logits = sess.run(None, feed)[0].reshape(-1)
        return 1 / (1 + np.exp(-logits))

    groups = {}
    for r in load(a.candidates):
        groups.setdefault(r["persona"]["id"], []).append(r)
    batches = [sorted(g, key=lambda r: r["rank"])[:a.top] for g in groups.values()]
    times = []
    for n in range(a.repeat + 1):
        t0 = time.perf_counter()
        score(batches[n % len(batches)])
        if n:
            times.append(time.perf_counter() - t0)
    times.sort()
    print(json.dumps({"model": str(a.model.name), "file": a.file, "max_length": a.max_length, "top": a.top, "threads": a.threads,
                      "size_mb": round((a.model / a.file).stat().st_size / 1e6, 1),
                      "p50_s": round(statistics.median(times), 3), "p95_s": round(times[int(0.95 * len(times)) - 1], 3)},
                     ensure_ascii=False))
    if a.scores_out:
        rows = [r for g in groups.values() for r in g]
        out = []
        for i in range(0, len(rows), 32):
            part = rows[i:i + 32]
            out += [{"key": r["key"], "score": round(float(v) * 10, 3)} for r, v in zip(part, score(part))]
        a.scores_out.write_text("".join(json.dumps(x) + "\n" for x in out), encoding="utf-8")


if __name__ == "__main__":
    main()
