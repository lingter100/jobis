"""서비스 제공용 묶음 분석 입력 만들기: 진행 중 공고 전체를 학습 때와 같은 규칙으로 manifest로 만든다.

사용: python build_serving_manifest.py --data ~/jobis-gpu/data --out ~/jobis-gpu/data/serving/posting_extract/20261026 --today 20261026
- 대상: 원문 수집 성공(posting_details.status='ok')이고 마감일이 오늘 이후이거나 없는 공고
- 입력 방식은 01_build_dataset과 같다: 화면 캡처가 있으면 image(타일 + 본문 4,000자), 없으면 본문 300자 이상일 때 text(12,000자)
- 마감일이 있는 공고를 먼저, 그다음 마감일 없는 공고 순서로 쓴다(부분 실행에서도 진행 중 공고부터 채워지게)
"""
import argparse
import html
import json
import re
import sqlite3
from collections import Counter
from pathlib import Path

from PIL import Image

MIN_TEXT, MAX_TEXT, IMAGE_TEXT = 300, 12000, 4000
TILE_H, TILE_OVERLAP, MAX_TILES = 1400, 200, 16
BLOCK_END = re.compile(r"(?i)<\s*(br|/p|/div|/li|/tr|/h[1-6]|/table)\b[^>]*>")


def html_to_text(h):
    h = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", h or "")
    h = BLOCK_END.sub("\n", h)
    t = html.unescape(re.sub(r"<[^>]+>", " ", h))
    t = re.sub(r"[ \t\r\f\v ]+", " ", t)
    return re.sub(r"\s*\n\s*", "\n", t).strip()


def make_tiles(image_path, tile_dir, out_dir, pid, max_tiles=MAX_TILES):
    paths = []
    with Image.open(image_path) as im:
        im = im.convert("RGB")
        w, h = im.size
        tops = list(range(0, max(h - TILE_OVERLAP, 1), TILE_H - TILE_OVERLAP))
        for i, top in enumerate(tops[:max_tiles]):
            path = tile_dir / f"{pid}_{i:02d}.jpg"
            if not path.exists():
                im.crop((0, top, w, min(top + TILE_H, h))).save(path, quality=90)
            paths.append(path.relative_to(out_dir).as_posix())
    return paths, len(tops) > max_tiles


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, required=True, help="jobs.db와 posting_images/가 있는 폴더")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--today", required=True, help="YYYYMMDD. 이 날짜 이후 마감 공고만")
    ap.add_argument("--max-tiles", type=int, default=MAX_TILES, help="공고 이미지 하나의 타일 최대 수 (EXP-0162)")
    a = ap.parse_args()
    out = a.out.expanduser()
    if (out / "manifest_serving.jsonl").exists():
        raise SystemExit(f"{out}/manifest_serving.jsonl 이 이미 있다 (덮어쓰지 않음)")
    tile_dir = out / "tiles"
    tile_dir.mkdir(parents=True, exist_ok=True)
    data = a.data.expanduser()
    con = sqlite3.connect(f"file:{data / 'jobs.db'}?mode=ro", uri=True)
    rule_questions = {pid: json.loads(q) for pid, q in con.execute("SELECT posting_id, questions FROM posting_questions")}
    rows = con.execute("""
        SELECT p.id, p.source, p.title, p.org, p.url, p.posted_date, p.due_date, d.html
        FROM postings p JOIN posting_details d ON d.posting_id = p.id AND d.status = 'ok'
        WHERE (length(p.due_date) = 8 AND p.due_date >= ?) OR p.due_date IS NULL OR p.due_date = ''
        ORDER BY (p.due_date IS NULL OR p.due_date = ''), p.due_date, p.id
    """, (a.today,)).fetchall()
    image_dir = data / "posting_images"
    items, skipped = [], Counter()
    for pid, source, title, org, url, posted, due, body in rows:
        text = html_to_text(body)
        item = {"id": pid, "source": source, "org": (org or "").strip(), "rule_questions": rule_questions.get(pid, []),
                "meta": {"title": title, "org": org, "url": url, "posted": posted, "due": due}, "split": "serving"}
        if (image_dir / f"{pid}.jpg").exists():
            item.update(mode="image", text=text[:IMAGE_TEXT])
            item["tiles"], item["too_long"] = make_tiles(image_dir / f"{pid}.jpg", tile_dir, out, pid, a.max_tiles)
        elif len(text) >= MIN_TEXT:
            item.update(mode="text", text=text[:MAX_TEXT])
        else:
            skipped["short_text_no_capture"] += 1
            continue
        items.append(item)
    with (out / "manifest_serving.jsonl").open("w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps(it, ensure_ascii=False) + "\n")
    info = {"today": a.today, "candidates": len(rows), "items": len(items), "skipped": dict(skipped),
            "modes": dict(Counter(i["mode"] for i in items)), "sources": dict(Counter(i["source"].split(":")[0] for i in items))}
    (out / "build_info.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(info, ensure_ascii=False))


if __name__ == "__main__":
    main()
