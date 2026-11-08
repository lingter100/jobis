"""개발 사이트 공개 API에서 분석이 없는 공고를 읽어 서비스 분석 입력(manifest + tiles)과 공유 DB 공고 행을 만든다.

개발 사이트(EC2 개발 수집기, ADR-0046)의 새 공고는 팀 공유 MySQL에 없어서 분석 결과를 붙일 수 없다.
이 도구는 공개 API(목록·상세·원문 캡처)만 읽고, 내려받은 공유 DB(--shared-db)와 대조해
1) 공유 DB에 공고가 없거나 2) 있어도 성공 분석이 없는 직무만 고른다.
- 공유 DB에 있는 직무: 그 행의 id·url을 그대로 쓴다.
- 없는 직무: id는 --id-offset + 개발 행 번호, url은 출처 규칙으로 복원한다(겹치는 공고 대조 98.9% 일치, EXP-0162).
  복원이 틀리면 개발 API가 결과를 ANALYSIS_INPUT_MISMATCH로 보여 주므로 잘못 붙지는 않는다.
입력 규칙(본문 300자, 캡처가 있으면 이미지 타일 + 본문 4,000자)은 build_serving_manifest.py와 같다.

python build_site_manifest.py --base https://<개발 사이트> --shared-db <pull한 jobs.db> --out <폴더> [--max-tiles 40]
"""
import argparse
import io
import json
import re
import sqlite3
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit

import requests
from build_serving_manifest import IMAGE_TEXT, MAX_TEXT, MIN_TEXT, TILE_H, TILE_OVERLAP, html_to_text
from PIL import Image

UA = {"User-Agent": "jobis-analysis-fill/1.0"}
W24 = "https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo={}&infoTypeCd={}&infoTypeGroup={}"
HOST_CODE = {"www.saramin.co.kr": "CSI", "www.wanted.co.kr": "CWT", "www.jobkorea.co.kr": "CJK", "job.incruit.com": "CIN",
             "recruit.incruit.com": "CIN", "job.kosmes.or.kr": "KOS", "www.worker.co.kr": "CWK"}
SOURCES = ("alio_web", "rallit", "demoday", "work24", "greeting", "recruiter")


def split_id(position_id, group_sources):
    """'<source>-<source_id>-1' → (source, source_id). group:* 출처는 공유 DB의 출처 목록으로 가른다."""
    if not position_id.endswith("-1"):
        return None, None
    base = position_id[:-2]
    for s in sorted(group_sources, key=len, reverse=True) + list(SOURCES):
        if base.startswith(s + "-"):
            return s, base[len(s) + 1:]
    return None, None


def stored_url(source, source_id, apply_url):
    """수집기가 postings.url에 저장하는 주소를 출처 규칙으로 복원한다."""
    b = source.split(":")[0]
    if b == "alio_web":
        return f"https://job.alio.go.kr/recruitview.do?idx={source_id}"
    if b == "rallit":
        return f"https://www.rallit.com/positions/{source_id}"
    if b == "demoday":
        return f"https://demoday.co.kr/recruits/{source_id}"
    if b in ("greeting", "recruiter"):
        host, num = source_id.rsplit(":", 1)
        return f"https://{host}/o/{num}" if b == "greeting" else f"https://{host}/career/jobs/{num}"
    if b == "work24":
        if source_id.startswith("K"):
            return W24.format(source_id, "VALIDATION", "tb_workinfoworknet")
        host = urlsplit(apply_url or "").hostname
        if host == "www.work24.go.kr" and "wantedAuthNo=" + source_id in (apply_url or ""):
            return apply_url
        return W24.format(source_id, HOST_CODE.get(host, "CAT"), "tb_workinfogubun")
    return apply_url or None  # group:* 는 공개 지원 주소가 대부분 원 주소다


def get(session, url, timeout=60, tries=3):
    for k in range(tries):
        try:
            r = session.get(url, headers=UA, timeout=timeout)
            if r.status_code == 200:
                return r
            if r.status_code == 404:
                return None
        except requests.RequestException:
            pass
        time.sleep(2 * (k + 1))
    return None


def tiles_from(image_bytes, tile_dir, out, pid, max_tiles):
    with Image.open(io.BytesIO(image_bytes)) as im:
        im = im.convert("RGB")
        w, h = im.size
        tops = list(range(0, max(h - TILE_OVERLAP, 1), TILE_H - TILE_OVERLAP))
        paths = []
        for i, top in enumerate(tops[:max_tiles]):
            path = tile_dir / f"{pid}_{i:02d}.jpg"
            im.crop((0, top, w, min(top + TILE_H, h))).save(path, quality=90)
            paths.append(path.relative_to(out).as_posix())
    return paths, len(tops) > max_tiles


IMG_SRC = re.compile(r"""<img[^>]+src=["']([^"']+)["']""", re.IGNORECASE)


def tiles_from_urls(session, urls, tile_dir, out, pid, max_tiles):
    """본문이 짧은 이미지 공고: 본문 속 원문 이미지를 받아 카페 공고와 같은 규칙(가로 1,200px, 높이 1,400px 타일)으로 자른다."""
    paths = []
    for k, src in enumerate(urls[:40]):
        if len(paths) >= max_tiles:
            break
        try:
            r = session.get(src, headers=UA, timeout=30)
            im = Image.open(io.BytesIO(r.content)).convert("RGB") if r.status_code == 200 else None
        except Exception:  # noqa: BLE001 -- 받지 못한 이미지는 건너뛴다
            im = None
        if im is None or im.size[0] < 300 or im.size[1] < 200:
            continue
        w, h = im.size
        if w > 1200:
            im = im.resize((1200, int(h * 1200 / w)))
            w, h = im.size
        for i, top in enumerate(range(0, max(h - TILE_OVERLAP, 1), TILE_H - TILE_OVERLAP)):
            if len(paths) >= max_tiles:
                break
            path = tile_dir / f"{pid}_{k:02d}_{i:02d}.jpg"
            im.crop((0, top, w, min(top + TILE_H, h))).save(path, quality=90)
            paths.append(path.relative_to(out).as_posix())
    return paths


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--shared-db", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--id-offset", type=int, default=9_000_000)
    ap.add_argument("--max-tiles", type=int, default=40)  # EXP-0162
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int)
    a = ap.parse_args()
    out = a.out
    if (out / "manifest_site.jsonl").exists():
        raise SystemExit(f"{out}/manifest_site.jsonl 이 이미 있다 (덮어쓰지 않음)")
    tile_dir = out / "tiles"
    tile_dir.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(f"file:{a.shared_db.resolve().as_posix()}?mode=ro", uri=True)
    groups = {s for (s,) in con.execute("SELECT DISTINCT source FROM postings WHERE source LIKE 'group:%'")}
    shared = {(s, i): (pid, u) for pid, s, i, u in con.execute("SELECT id, source, source_id, url FROM postings")}
    analyzed = {pid for (pid,) in con.execute("SELECT posting_id FROM posting_analysis WHERE status='ok'")}
    # 이전 실행이 이미 id_offset + 개발 행 번호로 넣은 행은 허용한다. 수집기가 만든 행만 그 아래에 있어야 한다
    max_shared = con.execute("SELECT MAX(id) FROM postings WHERE raw IS NULL OR raw NOT LIKE '%dev-site-api%'"
                             ).fetchone()[0] or 0
    if max_shared >= a.id_offset:
        raise SystemExit(f"공유 DB 수집기 행 최대 id {max_shared}가 --id-offset 이상이다")
    taken = {pid for (pid,) in con.execute("SELECT id FROM postings WHERE id >= ?", (a.id_offset,))}

    s = requests.Session()
    listing = get(s, f"{a.base}/api/v1/job-postings", timeout=300).json()["items"]
    jobs, skipped = [], Counter()
    for item in listing:
        for pos in item["positions"]:
            src, sid = split_id(pos["id"], groups)
            if src is None:
                skipped["unknown_id"] += 1
                continue
            hit = shared.get((src, sid))
            if hit and hit[0] in analyzed:
                skipped["already_analyzed"] += 1
                continue
            pid, url = hit if hit else (a.id_offset + pos["rowId"], stored_url(src, sid, pos.get("applyUrl")))
            if not url:
                skipped["no_url"] += 1
                continue
            if not hit and pid in taken:
                # 개발 DB 행 번호가 재사용됐다. 다른 공고 분석이 붙지 않게 건너뛴다
                skipped["id_conflict"] += 1
                continue
            jobs.append({"item": item, "pos": pos, "id": pid, "source": src, "source_id": sid, "url": url,
                         "new": hit is None})
    jobs = jobs[: a.limit]
    print(f"[site] 목록 {len(listing)}건, 대상 직무 {len(jobs)} (새 공고 {sum(j['new'] for j in jobs)}), 제외 {dict(skipped)}",
          flush=True)

    def build(group):
        """공고 하나의 상세를 한 번만 읽고 그 안의 대상 직무를 모두 처리한다."""
        item = group[0]["item"]
        detail = get(s, f"{a.base}/api/v1/job-postings/{quote(item['id'], safe='')}")
        if detail is None:
            return [(job, None, "detail_failed") for job in group]
        dposs = {p.get("id"): p for p in detail.json().get("positions", [])}
        results = []
        for job in group:
            pos, dpos = job["pos"], dposs.get(job["pos"]["id"])
            if dpos is None or dpos.get("contentStatus") != "ok":
                results.append((job, None, "no_content"))
                continue
            text = html_to_text(dpos.get("content") or "")
            meta = {"title": item["title"], "org": item["companyName"], "url": job["url"],
                    "posted": (pos.get("startAt") or "").replace("-", "")[:8],
                    "due": (pos.get("endAt") or "").replace("-", "")[:8]}
            rec = {"id": job["id"], "source": job["source"], "org": (item["companyName"] or "").strip(),
                   "rule_questions": [], "meta": meta, "split": "site"}
            img = get(s, a.base + dpos["imageUrl"]) if dpos.get("imageUrl") else None
            if img is not None and img.headers.get("content-type", "").startswith("image/"):
                rec.update(mode="image", text=text[:IMAGE_TEXT])
                rec["tiles"], rec["too_long"] = tiles_from(img.content, tile_dir, out, job["id"], a.max_tiles)
            elif len(text) >= MIN_TEXT:
                rec.update(mode="text", text=text[:MAX_TEXT])
            elif tiles := tiles_from_urls(s, [urljoin(a.base + "/", u) for u in IMG_SRC.findall(dpos.get("content") or "")], tile_dir, out, job["id"],
                                          a.max_tiles):
                rec.update(mode="image", text=text[:IMAGE_TEXT], tiles=tiles, too_long=False, image_source="content")
                results.append((job, rec, "ok_content_images"))
                continue
            else:
                results.append((job, None, "short_text_no_image"))
                continue
            results.append((job, rec, "ok"))
        return results

    groups = {}
    for job in jobs:
        groups.setdefault(job["item"]["id"], []).append(job)
    items, rows, status = [], [], Counter()
    t0 = time.time()
    with ThreadPoolExecutor(a.workers) as ex:
        futures = [ex.submit(build, g) for g in groups.values()]
        for n, fut in enumerate(as_completed(futures), 1):
            for job, rec, st in fut.result():
                status[st] += 1
                if not rec:
                    continue
                items.append(rec)
                if job["new"]:
                    it, pos = job["item"], job["pos"]
                    rows.append({"id": job["id"], "source": job["source"], "source_id": job["source_id"],
                                 "title": it["title"], "org": it["companyName"], "url": job["url"],
                                 "posted_date": rec["meta"]["posted"] or None, "due_date": rec["meta"]["due"] or None,
                                 "first_seen": pos.get("firstSeenAt"), "dev_row_id": pos["rowId"],
                                 "public_id": pos["id"]})
            if n % 100 == 0:
                print(f"[site] 공고 {n}/{len(groups)} {time.time() - t0:.0f}초 {dict(status)}", flush=True)
    with (out / "manifest_site.jsonl").open("w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps(it, ensure_ascii=False) + "\n")
    with (out / "new_postings.jsonl").open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    info = {"listing": len(listing), "targets": len(jobs), "items": len(items), "new_postings": len(rows),
            "status": dict(status), "skipped": dict(skipped), "modes": dict(Counter(i["mode"] for i in items)),
            "too_long": sum(bool(i.get("too_long")) for i in items), "max_tiles": a.max_tiles}
    (out / "build_info.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(info, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
