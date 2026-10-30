"""기존 누락 기업의 공개 원문 읽기와 이미지 저장을 분리해 재처리한다."""
import argparse
import json
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from app.job_postings import clean_company

from . import company_logos as logos
from . import posting_metadata

FAST_TYPES = {'CSI', 'CJK', 'CWT', 'CAT', 'KOS', 'VALIDATION', 'CIN', 'CWK'}


def candidates(con, names):
    selected = {logos.name_key(clean_company(name)) for name in names}
    choices = {}
    for rid, name, url in con.execute('SELECT id,org,url FROM postings WHERE url IS NOT NULL ORDER BY last_seen DESC,source_id DESC'):
        key = logos.name_key(clean_company(name or ''))
        parsed = urlsplit(url)
        kind = parse_qs(parsed.query).get('infoTypeCd', [''])[0]
        if key not in selected or parsed.hostname != 'www.work24.go.kr' or kind not in FAST_TYPES:
            continue
        priority = 0 if kind == 'CSI' else 1
        if key not in choices or priority < choices[key][0]:
            choices[key] = (priority, rid, name, url)
    return [(rid, name, url) for _, rid, name, url in sorted(choices.values(), key=lambda row: row[0])]


def read_candidate(row):
    _rid, name, url = row
    try:
        result = posting_metadata.branding(url, name)
        result['checkedAt'] = time.time()
        return row, result, None
    except Exception as exc:  # noqa: BLE001 - 한 원문 실패가 다른 기업의 재처리를 중단하지 않는다.
        return row, None, type(exc).__name__


def save_evidence(con, row, result):
    rid, name, url = row
    con.execute('BEGIN IMMEDIATE')
    current = con.execute('SELECT org,url,raw FROM postings WHERE id=?', (rid,)).fetchone()
    if not current or current[:2] != (name, url):
        con.rollback()
        return False
    try:
        raw = json.loads(current[2] or '{}')
    except ValueError:
        raw = {}
    if not isinstance(raw, dict):
        raw = {}
    previous = raw.get('employerBranding') or {}
    if not isinstance(previous, dict) or previous.get('checkedAt', 0) <= result['checkedAt']:
        raw['employerBranding'] = result
        con.execute('UPDATE postings SET raw=? WHERE id=?', (json.dumps(raw, ensure_ascii=False), rid))
    con.commit()
    return True


def repair(con, names, *, workers=4, batch_size=10, reader=read_candidate):
    # 네트워크 읽기 스레드는 DB·파일을 쓰지 않는다. 호스트별 1초 간격은 기존 net.throttle 유지.
    if not 1 <= workers <= 4 or batch_size < 1:
        raise ValueError('작업자는 1~4개, 배치는 양수')
    items = [{'companyName': name} for name in names]
    logos.attach(con, items)
    missing = [item['companyName'] for item in items if not item.get('logoUrl')]
    rows = candidates(con, missing)
    report = {'target': len(rows), 'processed': 0, 'evidenceStored': 0, 'sourceFailed': 0,
              'assetsStored': 0, 'assetsFailed': 0, 'failures': {}}
    directory = logos.cache_dir(con)
    directory.mkdir(exist_ok=True, parents=True)
    batch = []

    def flush():
        if batch:
            # 기존 작업자와 같은 잠금·검증 경로를 사용한다. 읽기는 잠금 밖에서 병행한다.
            deadline = time.monotonic() + 120
            while True:
                entered = False
                try:
                    with logos.cache_lock(directory):
                        entered = True
                        result = logos._run(con, directory, logos.fetch, len(batch), 90, time.time, names=batch)
                    break
                except OSError as exc:
                    if entered or exc.errno not in (11, 13) or time.monotonic() >= deadline:
                        raise
                    time.sleep(.5)
            report['assetsStored'] += result['stored']
            report['assetsFailed'] += result['failed']
            batch.clear()
        temporary = directory / 'repair-progress.tmp'
        temporary.write_text(json.dumps(report, ensure_ascii=False), encoding='utf-8')
        temporary.replace(directory / 'repair-progress.json')
        print(json.dumps({key: value for key, value in report.items() if key not in {'failures', 'remaining'}}), flush=True)

    with ThreadPoolExecutor(max_workers=workers) as executor:
        futures = [executor.submit(reader, row) for row in rows]
        for future in as_completed(futures):
            row, result, error = future.result()
            report['processed'] += 1
            if result and save_evidence(con, row, result):
                report['evidenceStored'] += 1
                batch.append(clean_company(row[1]))
            else:
                report['sourceFailed'] += 1
                report['failures'][row[1]] = error or 'posting_changed'
            if len(batch) >= batch_size or report['processed'] % batch_size == 0:
                flush()
    flush()
    items = [{'companyName': name} for name in names]
    logos.attach(con, items)
    report['remaining'] = [item['companyName'] for item in items if not item.get('logoUrl')]
    flush()
    return report


def main():
    parser = argparse.ArgumentParser(description='기존 누락 기업 공개 로고 재처리')
    parser.add_argument('--database', required=True)
    parser.add_argument('--names', required=True, help='기업명 문자열 배열 JSON')
    parser.add_argument('--workers', type=int, default=4, choices=range(1, 5))
    args = parser.parse_args()
    names = json.loads(Path(args.names).read_text(encoding='utf-8'))
    if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
        parser.error('기업명 문자열 배열 필요')
    with sqlite3.connect(args.database, timeout=120) as con:
        repair(con, names, workers=args.workers)


if __name__ == '__main__':
    main()
