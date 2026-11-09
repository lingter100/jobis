"""EXP-0170: 모은 후보를 작업자와 같은 함수(nl_query_worker.Model.rerank)로 8B 재순위한다 (GPU 서버, Device0).

  CUDA_VISIBLE_DEVICES=<Device0> python rerank_offline.py --candidates candidates.jsonl --out rerank_8b.jsonl
- 입력: rerank_site_collect.py 출력(질의별 seeker·items[].posting)
- 출력 한 줄: {"qid", "scores": [{score, reason, evidence}, ...후보 순서], "sec"} + 끝에 요약 한 줄 출력
- 상주 작업자와 같은 모델·설정(gpu-mem 0.22, max_model_len 8192, temperature 0)으로 질의마다 후보 전체를 한 묶음으로 보낸다.
"""
import argparse
import json
import statistics
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "scripts")]  # GPU 서버에서는 같은 폴더, 저장소에서는 scripts/
from nl_query_worker import Model  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--model", default="Qwen/Qwen3-VL-8B-Instruct")
    ap.add_argument("--gpu-mem", type=float, default=0.22)
    a = ap.parse_args()
    rows = [json.loads(line) for line in a.candidates.read_text(encoding="utf-8").splitlines() if line.strip()]
    model = Model(a.model, a.gpu_mem)
    first = next(r for r in rows if r["items"])
    model.rerank(first["seeker"], [it["posting"] for it in first["items"][:2]])  # 첫 호출 준비 시간은 재지 않는다
    secs = []
    with a.out.open("w", encoding="utf-8") as f:
        for row in rows:
            postings = [it["posting"] for it in row["items"]]
            started = time.time()
            scores = model.rerank(row["seeker"], postings) if postings else []
            sec = round(time.time() - started, 3)
            if postings:
                secs.append(sec)
            f.write(json.dumps({"qid": row["qid"], "scores": scores, "sec": sec}, ensure_ascii=False) + "\n")
    secs.sort()
    print("[rerank-offline] DONE", json.dumps({"queries": len(secs), "p50": statistics.median(secs),
                                                "p95": secs[int(len(secs) * 0.95) - 1], "max": secs[-1]}), flush=True)


if __name__ == "__main__":
    main()
