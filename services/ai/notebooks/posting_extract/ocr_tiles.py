"""이미지 공고 타일을 EasyOCR로 읽어 글로 바꾼다 (EXP-0023). envs/ocr 환경에서 실행한다.

python ocr_tiles.py --manifest MANIFEST.jsonl --ids SAMPLE1.jsonl,SAMPLE2.jsonl --out OUT.jsonl
타일마다 문단 단위로 읽어 줄바꿈으로 잇고, 공고마다 한 줄({id, text, tiles, sec})로 쓴다.
"""
import argparse
import json
import time
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", type=Path, required=True)
    ap.add_argument("--ids", required=True, help="대상 공고 id가 든 jsonl 목록(쉼표). 없으면 이미지 공고 전부")
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    import easyocr

    ids = set()
    for p in a.ids.split(","):
        ids |= {str(json.loads(line)["id"]) for line in Path(p).read_text(encoding="utf-8").split("\n") if line.strip()}
    items = [json.loads(line) for line in a.manifest.read_text(encoding="utf-8").split("\n") if line.strip()]
    items = [it for it in items if it.get("tiles") and (not ids or str(it["id"]) in ids)]
    reader = easyocr.Reader(["ko", "en"], gpu=True)
    root = a.manifest.parent
    with a.out.open("w", encoding="utf-8") as f:
        for it in items:
            t0 = time.time()
            parts = []
            for tile in it["tiles"]:
                parts.extend(reader.readtext(str(root / tile), detail=0, paragraph=True))
            f.write(json.dumps({"id": it["id"], "text": "\n".join(parts), "tiles": len(it["tiles"]),
                                "sec": round(time.time() - t0, 2)}, ensure_ascii=False) + "\n")
            f.flush()
    print(f"[ocr] {len(items)}건 완료", flush=True)


if __name__ == "__main__":
    main()
