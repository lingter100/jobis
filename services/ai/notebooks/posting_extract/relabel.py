"""저장된 원출력(raw)에 지정한 모듈의 후처리를 다시 적용해 새 라벨 파일을 만든다. 모델을 다시 돌리지 않는다.

python relabel.py --labels IN.jsonl --manifest MANIFEST.jsonl --out OUT.jsonl --extract-module extract_v32
원본 파일은 바꾸지 않는다. 같은 id가 여러 줄이면 그대로 모두 다시 처리한다(학습·평가 코드가 성공 행을 고른다).
"""
import argparse
import importlib
import json
from collections import Counter
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", type=Path, required=True)
    ap.add_argument("--manifest", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--extract-module", default="extract_v32")
    a = ap.parse_args()
    assert not a.out.exists(), "기존 파일을 덮어쓰지 않는다"
    ext = importlib.import_module(a.extract_module)
    items = {}
    for line in a.manifest.read_text(encoding="utf-8").split("\n"):
        if line.strip():
            it = json.loads(line)
            items[it["id"]] = it
    counts = Counter()
    with a.out.open("w", encoding="utf-8") as f:
        for line in a.labels.read_text(encoding="utf-8").split("\n"):
            if not line.strip():
                continue
            r = json.loads(line)
            if r.get("finish_reason") == "stop":
                try:
                    r["label"], r["stats"] = ext.postprocess(r["raw"], items[r["id"]])
                    r["known_ratio"] = round(ext.known_ratio(r["label"]), 3)
                    r["status"], r["error"] = "ok", None
                    counts["header_url_dropped"] += r["stats"].get("header_url_dropped", 0)
                except Exception as e:  # noqa: BLE001 -- 실패도 원문과 함께 남긴다
                    r["label"], r["status"], r["error"] = None, "failed", f"{type(e).__name__}: {str(e)[:500]}"
            r["relabel"] = a.extract_module
            counts[r["status"]] += 1
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"[relabel] {dict(counts)}", flush=True)


if __name__ == "__main__":
    main()
