"""공개 공고만 읽는 로컬 미리보기. 인증 API/공유 DB/원격 서버에 쓰지 않는다.

실행: python -m app.public_preview --upstream https://공개개발서버 --database data/public-preview.db
"""
import argparse
import copy
import gzip
import json
import re
import sqlite3
import threading
import time
from collections import OrderedDict
from contextlib import closing, nullcontext
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import httpx

from app.job_postings import EMPLOYMENT_ORDER, _position_type, clean_company, employment_types
from collector import application_resolver, db, logo_queue, posting_metadata
from collector import company_logos as logos

SOURCE_ID = re.compile(r"^(demoday|alio_web|alio_api|alio_gap|rallit)-([0-9]{1,12})(?:-1)?$")
SAFE_ROUTE = re.compile(r"^/api/v1/(?:companies(?:/discover|/[0-9]{13}/insights)?|job-postings(?:/[A-Za-z0-9_%:.-]+){0,2}|posting-formats/[0-9]+|posting-images/[0-9]+\.jpg|images/[a-f0-9]+\.jpg)$")


def public_route(path):
    decoded = unquote(path)
    return bool(SAFE_ROUTE.fullmatch(decoded)) and ".." not in decoded and "%" not in decoded


class Preview:
    def __init__(self, upstream, database, *, reader=posting_metadata.read, logo_collect=None):
        parsed = urlsplit(upstream)
        logos.origin("https://" + (parsed.hostname or ""))
        if parsed.scheme != "https" or parsed.username or parsed.password or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
            raise ValueError("공개 HTTPS API 원점만 허용")
        self.upstream = upstream.rstrip("/")
        self.database = Path(database)
        self.database.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as con:
            con.executescript(db.SCHEMA)
            if "changed_at" not in {row[1] for row in con.execute("PRAGMA table_info(postings)")}:
                con.execute("ALTER TABLE postings ADD COLUMN changed_at TEXT")
                con.commit()
        with closing(self.connect()) as con:
            self.resolved = {logos.name_key(clean_company(row[0])) for row in con.execute("SELECT org FROM postings")}
        self.link_worker = application_resolver.ResolverWorker(connect=self.connect) if reader is posting_metadata.read else None
        logo_options = {'collect': logo_collect} if logo_collect is not None else {}
        self.logo_worker = logos.LogoWorker(connect=self.connect, **logo_options) if reader is posting_metadata.read else None
        self.reader = reader
        self.items = {}
        with closing(self.connect()) as con:
            self.known_companies = {row[0] for row in con.execute("SELECT source_id FROM companies WHERE source='public_posting'")}
            self.known_postings = set(con.execute("SELECT source,source_id FROM postings"))
        self.list_condition = threading.Condition()
        self.list_entry = None
        self.list_refreshing = False
        self.pending = OrderedDict()
        self.checked = {}
        self.failures = set()
        self.condition = threading.Condition()
        self.stopping = False
        self.thread = threading.Thread(target=self.work, name="public-posting-preview", daemon=True)
        self.thread.start()

    def list_response(self, *, reader=None, clock=time.monotonic):
        """공개 전체 목록만 짧게 재사용하며 오래된 자료는 뒤에서 갱신한다."""
        reader = reader or public_get
        with self.list_condition:
            now = clock()
            entry = self.list_entry
            if entry and now-entry[0] < 30:
                return entry[1]
            if entry and now-entry[0] < 300:
                if not self.list_refreshing:
                    self.list_refreshing = True
                    threading.Thread(target=self._refresh_list_background,args=(reader,clock),daemon=True).start()
                return entry[1]
            if self.list_refreshing:
                self.list_condition.wait_for(lambda:not self.list_refreshing,timeout=25)
                if self.list_entry and clock()-self.list_entry[0] < 300:
                    return self.list_entry[1]
                if self.list_refreshing:
                    raise TimeoutError('공개 목록 갱신 대기 시간 초과')
            self.list_refreshing = True
        return self._refresh_list(reader,clock)

    def _refresh_list(self, reader, clock):
        try:
            status,content_type,body = reader(self.upstream+'/api/v1/job-postings')
            compressed = None
            if status == 200:
                value = json.loads(body)
                if not isinstance(value,dict) or not isinstance(value.get('items'),list):
                    raise ValueError('공개 목록 형식 오류')
                self.remember(value)
                value['items'] = self.overlay_many(value['items'])
                body = json.dumps(value,ensure_ascii=False,separators=(',',':')).encode()
                compressed = gzip.compress(body,compresslevel=1)
            result = status,content_type,body,compressed
            if status == 200:
                with self.list_condition:
                    self.list_entry = clock(),result
            return result
        finally:
            with self.list_condition:
                self.list_refreshing = False
                self.list_condition.notify_all()

    def _refresh_list_background(self, reader, clock):
        try:
            self._refresh_list(reader,clock)
        except (httpx.HTTPError,ValueError,OSError):
            pass  # 마지막 성공 시각은 그대로 두어 5분 뒤에는 오래된 목록을 제공하지 않는다.

    def warm_list(self):
        try:
            self.list_response()
        except (httpx.HTTPError,ValueError,OSError):
            pass

    def connect(self):
        con = sqlite3.connect(self.database, timeout=5)
        con.execute("PRAGMA journal_mode=WAL")
        return con

    def remember(self, value):
        items = value.get("items", []) if isinstance(value, dict) and "items" in value else [value]
        # 공개 목록의 새 기업을 등록해 화면 방문 여부와 관계없이 반복 보완한다.
        with self.condition:
            new_companies = {logos.name_key(clean_company(item["companyName"])): clean_company(item["companyName"])
                             for item in items if isinstance(item, dict) and item.get("companyName")}
            new_companies = {key: name for key, name in new_companies.items() if key not in self.known_companies}
            if new_companies:
                with closing(self.connect()) as con:
                    for key, name in new_companies.items():
                        db.upsert_company(con, "public_posting", key, name)
                        logo_queue.enqueue(con, name)
                    con.commit()
                self.known_companies.update(new_companies)
            new_postings = []
            for item in items:
                if not isinstance(item,dict) or not item.get('id') or not item.get('companyName') or not item.get('applyUrl'):
                    continue
                match=re.fullmatch(r'(work24|demoday|alio_web|alio_api|alio_gap|rallit)-([0-9]{1,12})',item['id'])
                source,sid=match.groups() if match else ('public_resolution',item['id'])
                if (source,sid) not in self.known_postings:
                    new_postings.append((source,sid,item))
            if new_postings:
                with closing(self.connect()) as con:
                    for source,sid,item in new_postings:
                        db.upsert(con,source,sid,item.get('title',''),item['companyName'],item['applyUrl'])
                    con.commit()
                self.known_postings.update((source,sid) for source,sid,_ in new_postings)
            for item in items:
                if isinstance(item, dict) and item.get("id") and item.get("positions"):
                    self.items[item["id"]] = copy.deepcopy(item)

    def request(self, item, extra=False):
        if self.logo_worker is not None and not extra:
            self.logo_worker.request([item["companyName"]])
        if self.link_worker is not None and not extra:
            row_ids=[]
            with closing(self.connect()) as con:
                for p in item.get('positions',[])[:24]:
                    match=re.fullmatch(r'(work24|demoday|alio_web|alio_api|alio_gap|rallit)-(.+)-1',p['id'])
                    if not p.get('applyUrl'):continue
                    source,sid=match.groups() if match else ('public_resolution',p['id'])
                    db.upsert(con,source,sid,p['name'],item['companyName'],p['applyUrl'])
                    con.execute("UPDATE postings SET url=? WHERE source=? AND source_id=? AND (url IS NULL OR url='')",(p['applyUrl'],source,sid))
                    row_ids.append(con.execute('SELECT id FROM postings WHERE source=? AND source_id=?',(source,sid)).fetchone()[0])
                con.commit()
            self.link_worker.request(row_ids)
        positions = item.get("positions", [])
        candidates = positions[1:100] if extra else positions[:1]
        if not extra and SOURCE_ID.fullmatch(item["id"]) and not any(SOURCE_ID.fullmatch(p["id"]) for p in candidates):
            # 중복 병합 뒤 대표는 Demoday인데 직무 ID는 고용24로 남을 수 있다.
            candidates = [{"id": item["id"], "name": item["title"]}]
        tasks = []
        for position in candidates:
            match = SOURCE_ID.fullmatch(position["id"])
            if match:
                tasks.append(((match[1], match[2], item["companyName"]), position.get("name", item["title"])))
        if not tasks and not extra:
            tasks.append((("company", "directory", item["companyName"]), item["title"]))
        for key, title in tasks:
            with self.condition:
                if key in self.checked and time.monotonic() - self.checked[key] < (60 if key in self.failures else 3600):
                    continue
                if len(self.pending) < 2000:
                    self.pending[key] = title
                    if not extra:
                        self.pending.move_to_end(key, last=False)
                    self.condition.notify_all()

    def work(self):
        while True:
            with self.condition:
                self.condition.wait_for(lambda: self.stopping or self.pending)
                if self.stopping:
                    return
                (source, sid, company), title = next(iter(self.pending.items()))
                key = (source, sid, company)
            failed = False
            try:
                if source == "company":
                    with closing(self.connect()) as con:
                        db.upsert_company(con,"public_posting",logos.name_key(company),company)
                        con.commit()
                        if self.logo_worker is None:
                            logos.run(con,limit=1,budget=15,names=[company])
                else:
                    raw = self.reader(source, sid, company)
                    org = (raw.get("hiringOrganization") or {}).get("name") or raw.get("companyName") or company
                    with closing(self.connect()) as con:
                        db.upsert(con, source, sid, title, org, "", raw=raw)
                        previous = con.execute("SELECT raw FROM postings WHERE source=? AND source_id=?",(source,str(sid))).fetchone()
                        combined = json.loads(previous[0] or "{}") if previous else {}
                        combined.update(raw)
                        con.execute("UPDATE postings SET raw=?,org=? WHERE source=? AND source_id=?", (json.dumps(combined, ensure_ascii=False), org, source, str(sid)))
                        company_data = raw.get("hiringOrganization") or {}
                        homepage = company_data.get("url")
                        if isinstance(homepage, str):
                            try:
                                logos.origin(homepage.replace("http://", "https://", 1))
                                db.upsert_company(con, "posting_homepage", source + "-" + sid, clean_company(org), homepage=homepage)
                            except ValueError:
                                pass
                        con.commit()
                        if self.logo_worker is None:
                            logos.run(con, limit=1, budget=15, names=[company])
                self.resolved.add(logos.name_key(company))
            except Exception as exc:  # noqa: BLE001 - 공개 출처 실패는 요청 처리에 전파하지 않는다.
                failed = True
                print(f"[public-preview] {source}: {type(exc).__name__}", flush=True)
                # 원문/고용형태 실패가 독립된 기업 로고 확보를 막지 않는다.
                if self.logo_worker is None:
                    try:
                        with closing(self.connect()) as con:
                            db.upsert_company(con,"public_posting",logos.name_key(clean_company(company)),clean_company(company))
                            con.commit()
                            logos.run(con,limit=1,budget=15,names=[company])
                    except Exception as logo_exc:  # noqa: BLE001 - 개별 로고 실패도 다음 작업으로 회복
                        print(f"[public-preview-logo] {type(logo_exc).__name__}", flush=True)
            with self.condition:
                self.pending.pop(key, None)
                self.checked[key] = time.monotonic()
                if failed:
                    self.failures.add(key)
                else:
                    self.failures.discard(key)

    def overlay(self, item, *, _logos=True, _known=None, _con=None):
        from collector.application_links import apply_reviewed_links
        result = apply_reviewed_links(copy.deepcopy(item))
        if _known is not None and logos.name_key(clean_company(item["companyName"])) not in _known:
            return result

        types = []
        with (nullcontext(_con) if _con is not None else closing(self.connect())) as con:
            for position in result.get("positions", []):
                match = re.fullmatch(r"(work24|demoday|alio_web|alio_api|alio_gap|rallit)-(.+?)(?:-1)?", position["id"])
                if not match and len(result.get("positions", [])) == 1:
                    match = SOURCE_ID.fullmatch(item["id"])
                row = con.execute("SELECT org,raw FROM postings WHERE source=? AND source_id=?", match.groups()[:2]).fetchone() if match else None
                if row is None:
                    row=con.execute("SELECT org,raw FROM postings WHERE source='public_resolution' AND source_id=?",(position['id'],)).fetchone()
                    if row:match=('public_resolution',position['id'])
                if row is None and len(result.get('positions',[]))==1:
                    representative=SOURCE_ID.fullmatch(item['id'])
                    if representative:
                        row=con.execute('SELECT org,raw FROM postings WHERE source=? AND source_id=?',representative.groups()[:2]).fetchone()
                        if row:match=representative
                if row and posting_metadata.matches(row[0], item["companyName"]):
                    raw = json.loads(row[1] or "{}")
                    position["applyUrl"] = application_resolver.destination(raw,posting_metadata.original_apply_url(match[1],raw) or position.get("applyUrl", ""))
                    resolution=application_resolver.stored(raw)
                    if resolution:
                        position["applicationLinkStatus"]=resolution["status"]
                        position["applicationClosed"]=resolution["status"]=="closed"
                    if any(key not in {"applicationResolution", "employerBranding"} for key in raw):
                        position["employmentTypes"] = employment_types(match[1], row[1], position["name"], raw)
                        position["employmentType"] = _position_type(position["employmentTypes"])
                types.extend(position.get("employmentTypes", []))
            if result.get("positions"):
                result["applyUrl"] = result["positions"][0].get("applyUrl",result.get("applyUrl",""))
            if types:
                result["employmentTypes"] = [kind for kind in EMPLOYMENT_ORDER if kind in types]
            if _logos:
                logos.attach(con, [result])
        return apply_reviewed_links(result)

    def overlay_many(self, items):
        # 한 목록의 모든 공고는 같은 연결에서 읽는다. 공고별 재연결·WAL 설정을 반복하지 않는다.
        with closing(self.connect()) as con:
            known={logos.name_key(clean_company(org)) for org, in con.execute('SELECT DISTINCT org FROM postings WHERE raw IS NOT NULL') if org}
            result=[self.overlay(item,_logos=False,_known=known,_con=con) for item in items]
            logos.attach(con,result)
        return result

    def metadata(self, ids):
        with self.condition:
            items = [copy.deepcopy(self.items[key]) for key in ids if key in self.items]
        result = []
        for item in reversed(items):
            self.request(item)
        for value in self.overlay_many(items):
            patch = {key: value[key] for key in ("id", "employmentTypes", "logoUrl", "applyUrl") if key in value}
            patch["positions"] = [{key: p[key] for key in ("id", "employmentTypes", "employmentType", "applyUrl", "applicationClosed", "applicationLinkStatus") if key in p} for p in value["positions"]]
            result.append(patch)
        for item in items:
            self.request(item, extra=True)
        with self.condition:
            pending = bool(self.pending)
        pending = pending or (self.logo_worker is not None and any(not item.get("logoUrl") for item in result))
        pending = pending or (self.link_worker is not None and any(p.get("applicationLinkStatus", "pending")=="pending" for item in result for p in item["positions"]))
        return {"items": result, "pending": pending}

    def close(self):
        if self.logo_worker is not None:self.logo_worker.close()
        if self.link_worker is not None:self.link_worker.close()
        with self.condition:
            self.stopping = True
            self.condition.notify_all()
        self.thread.join(timeout=1)


def public_get(url):
    """잘린 공개 GET은 한 번 재시도하고 완전한 응답만 사용한다."""
    for attempt in range(2):
        try:
            with httpx.Client(timeout=12, trust_env=False, follow_redirects=False) as client, client.stream("GET", url, headers={"Accept-Encoding": "gzip", "Connection": "close"}) as response:
                if response.status_code >= 500 and not attempt:
                    continue
                chunks, size = [], 0
                for chunk in response.iter_bytes():
                    size += len(chunk)
                    if size > 50 * 1024 * 1024:
                        raise ValueError("공개 응답 크기 초과")
                    chunks.append(chunk)
                return response.status_code, response.headers.get("content-type", "application/json"), b"".join(chunks)
        except httpx.TransportError:
            if attempt:
                raise
    raise RuntimeError("공개 응답 재시도 종료")


def handler(preview):
    class Handler(BaseHTTPRequestHandler):
        def reply(self, status, body, content_type="application/json", content_encoding=None):
            self.send_response(status)
            self.send_header("Access-Control-Allow-Origin", "http://localhost:3000")
            self.send_header("Content-Type", content_type)
            self.send_header("Vary", "Accept-Encoding")
            if content_encoding:self.send_header("Content-Encoding",content_encoding)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
                pass

        def do_GET(self):
            path = urlsplit(self.path)
            if path.path == "/api/v1/job-posting-metadata":
                ids = parse_qs(path.query).get("ids", [""])[0].split(",")
                if len(ids) > 24 or any(len(key) > 150 for key in ids):
                    self.reply(400, b'{}')
                    return
                self.reply(200, json.dumps(preview.metadata(ids), ensure_ascii=False).encode())
                return
            if path.path.startswith("/api/v1/company-logos/"):
                filename = path.path.rsplit("/", 1)[-1]
                if not re.fullmatch(r"[a-f0-9]{64}\.(?:png|svg)", filename):
                    self.reply(404, b'{}')
                    return
                file = preview.database.parent / "company_logos" / filename
                if not file.is_file():
                    self.reply(404, b'{}')
                    return
                self.send_response(200)
                self.send_header("Access-Control-Allow-Origin", "http://localhost:3000")
                self.send_header("Content-Type", "image/svg+xml" if filename.endswith(".svg") else "image/png")
                self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.end_headers()
                self.wfile.write(file.read_bytes())
                return
            if not public_route(path.path):
                self.reply(404, b'{}')
                return
            try:
                if path.path == '/api/v1/job-postings' and not path.query:
                    status,content_type,body,compressed = preview.list_response()
                    use_gzip = compressed is not None and 'gzip' in (self.headers.get('Accept-Encoding') or '')
                    self.reply(status,compressed if use_gzip else body,content_type,'gzip' if use_gzip else None)
                    return
                status, content_type, body = public_get(preview.upstream + self.path)
                if status == 200 and "json" in content_type and not path.path.startswith("/api/v1/companies"):
                    value = json.loads(body)
                    preview.remember(value)
                    if isinstance(value, dict) and value.get("positions"):
                        preview.request(value)
                        value = preview.overlay(value)
                    elif isinstance(value, dict) and isinstance(value.get("items"), list):
                        value["items"] = preview.overlay_many(value["items"])
                    body = json.dumps(value, ensure_ascii=False).encode()
                self.reply(status, body, content_type)
            except (httpx.HTTPError, ValueError, OSError):
                self.reply(502, b'{"detail":"Public posting preview unavailable"}')

        def log_message(self, *args):
            pass
    return Handler


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="공개 공고 읽기 전용 로컬 미리보기")
    parser.add_argument("--upstream", required=True)
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--logo-companies", type=Path, help="전체 재처리할 기업명 JSON 배열 (수집 DB 옆 진행 기록 저장)")
    args = parser.parse_args()
    from collector.logo_backfill import from_file
    collect = from_file(args.logo_companies) if args.logo_companies else None
    preview = Preview(args.upstream, args.database, logo_collect=collect)
    threading.Thread(target=preview.warm_list,name='public-list-warm',daemon=True).start()
    try:
        print("Public posting preview ready on 127.0.0.1", flush=True)
        ThreadingHTTPServer(("127.0.0.1", args.port), handler(preview)).serve_forever()
    finally:
        preview.close()
