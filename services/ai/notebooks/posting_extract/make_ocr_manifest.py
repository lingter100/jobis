"""OCR 글로 이미지 공고 입력을 바꾼 manifest를 만든다 (EXP-0024).

python make_ocr_manifest.py --manifest MANIFEST.jsonl --ocr OCR.jsonl --out-only B.jsonl --out-both C.jsonl
B(--out-only): 타일을 빼고 OCR 글만 본문으로 넣는다(텍스트 공고처럼 입력).
C(--out-both): 타일은 두고 화면 텍스트 자리에 OCR 글을 넣는다.
"""
import argparse
import json
from pathlib import Path

MAX_TEXT = 12000


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", type=Path, required=True)
    ap.add_argument("--ocr", type=Path, required=True)
    ap.add_argument("--out-only", type=Path, required=True)
    ap.add_argument("--out-both", type=Path, required=True)
    a = ap.parse_args()
    ocr = {str(r["id"]): r["text"] for r in map(json.loads, filter(str.strip, a.ocr.read_text(encoding="utf-8").split("\n")))}
    items = [json.loads(line) for line in a.manifest.read_text(encoding="utf-8").split("\n") if line.strip()]
    only, both = [], []
    for it in items:
        text = ocr.get(str(it["id"]))
        if text is None:
            continue
        only.append({**it, "mode": "text", "text": text[:MAX_TEXT], "tiles": [], "input_variant": "ocr_only"})
        both.append({**it, "text": text[:MAX_TEXT], "input_variant": "ocr_with_images"})
    for path, rows in ((a.out_only, only), (a.out_both, both)):
        path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    print(f"[ocr-manifest] {len(only)}건", flush=True)


if __name__ == "__main__":
    main()
