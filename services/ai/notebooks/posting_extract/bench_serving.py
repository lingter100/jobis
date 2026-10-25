"""vLLM OpenAI 호환 서버에 공고 분석 요청을 동시에 보내 지연·처리량을 잰다 (EXP-0008).

서버는 따로 띄운다: vllm serve <모델> --port P --max-model-len 49152 --limit-mm-per-prompt '{"image":16}'
  --allowed-local-media-path <v1 폴더> [--quantization fp8]
python bench_serving.py --manifest v1/manifest_eval.jsonl --model <모델> --port P --out reports/bench_<태그>.json
요청은 run_teacher.py와 같은 프롬프트·생성 스키마·생성 설정(temperature 0, 탭·줄바꿈 공백 토큰 금지)을 쓴다.
"""
import argparse
import asyncio
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract_v3 import MODEL_SCHEMA, build_messages, postprocess  # noqa: E402


def banned_whitespace_tokens(model):
    """run_teacher.py와 같은 기준의 공백 전용 탭·줄바꿈 토큰 (TS-0005)."""
    from transformers import AutoTokenizer

    tok = AutoTokenizer.from_pretrained(model)
    special = set(tok.all_special_ids)
    banned = []
    for i in range(len(tok)):
        s = tok.decode([i])
        if i not in special and s and s.isspace() and any(c in s for c in "\t\n\r"):
            banned.append(i)
    return banned[:1024]


def percentile(values, p):
    values = sorted(values)
    return values[min(len(values) - 1, int(round(p / 100 * (len(values) - 1))))] if values else None


async def run_level(client, model, items, tile_root, concurrency, max_tokens, logit_bias):
    sem = asyncio.Semaphore(concurrency)
    results = []

    async def one(it):
        async with sem:
            t0 = time.perf_counter()
            rec = {"id": it["id"]}
            try:
                r = await client.chat.completions.create(
                    model=model, messages=build_messages(it, tile_root), temperature=0.0, max_tokens=max_tokens,
                    logit_bias=logit_bias, extra_body={"structured_outputs": {"json": MODEL_SCHEMA}})
                c = r.choices[0]
                rec.update(finish_reason=c.finish_reason, output_tokens=r.usage.completion_tokens,
                           prompt_tokens=r.usage.prompt_tokens)
                try:
                    if c.finish_reason != "stop":
                        raise ValueError(c.finish_reason)
                    postprocess(c.message.content, it)
                    rec["ok"] = True
                except Exception:  # noqa: BLE001 -- 형식 실패는 지표로만 센다
                    rec["ok"] = False
            except Exception as e:  # noqa: BLE001 -- 요청 실패도 결과로 남긴다
                rec.update(ok=False, error=f"{type(e).__name__}: {str(e)[:200]}")
            rec["latency"] = round(time.perf_counter() - t0, 3)
            results.append(rec)

    t0 = time.perf_counter()
    await asyncio.gather(*(one(it) for it in items))
    wall = time.perf_counter() - t0
    lat = [r["latency"] for r in results if "error" not in r]
    out_tok = sum(r.get("output_tokens") or 0 for r in results)
    return {
        "concurrency": concurrency, "requests": len(items), "wall_sec": round(wall, 1),
        "items_per_sec": round(len(items) / wall, 3), "output_tokens_per_sec": round(out_tok / wall, 1),
        "latency_p50": percentile(lat, 50), "latency_p95": percentile(lat, 95),
        "request_errors": sum("error" in r for r in results), "format_failed": sum(not r["ok"] for r in results),
        "first_error": next((r["error"] for r in results if "error" in r), None),
    }


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", type=Path, required=True)
    ap.add_argument("--model", required=True, help="서버에 띄운 모델 이름(경로)과 같게")
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--max-tokens", type=int, default=12288)
    ap.add_argument("--levels", default="1:32,8:96,32:200", help="동시 요청 수:요청 수 목록")
    a = ap.parse_args()

    from openai import AsyncOpenAI

    items = [json.loads(line) for line in a.manifest.read_text(encoding="utf-8").split("\n") if line.strip()]
    tile_root = a.manifest.parent
    banned = banned_whitespace_tokens(a.model)
    logit_bias = {str(i): -100 for i in banned}
    client = AsyncOpenAI(base_url=f"http://127.0.0.1:{a.port}/v1", api_key="local", timeout=900)
    await run_level(client, a.model, items[:2], tile_root, 1, a.max_tokens, logit_bias)  # 예열
    report = {"model": a.model, "manifest": str(a.manifest), "banned_whitespace_tokens": len(banned), "levels": []}
    for spec in a.levels.split(","):
        conc, n = (int(x) for x in spec.split(":"))
        level = await run_level(client, a.model, items[:n], tile_root, conc, a.max_tokens, logit_bias)
        print(f"[bench] {json.dumps(level, ensure_ascii=False)}", flush=True)
        report["levels"].append(level)
    a.out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("[bench] DONE", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
