"""공식 홈페이지 로고 확보·캐시·출처 경계. 네트워크 응답은 시험 자료다."""
import io
import json
import sqlite3

import pytest
from PIL import Image

from collector import company_logos as logos


@pytest.fixture
def con(tmp_path):
    connection = sqlite3.connect(tmp_path / "jobs.db")
    connection.execute("CREATE TABLE companies(name TEXT, homepage TEXT)")
    yield connection
    connection.close()


def png():
    image = io.BytesIO()
    Image.new("RGB", (64, 32), "blue").save(image, "PNG")
    return image.getvalue()


def provider(calls, *, robots="User-agent: *\nAllow: /", html='<img class="logo" src="/logo.png">'):
    def get(url, limit=logos.MAX_BYTES):
        calls.append(url)
        if url.endswith("robots.txt"):
            return 200, "text/plain", robots.encode(), url
        if url.endswith(".png"):
            return 200, "image/png", png(), url
        return 200, "text/html", html.encode(), url
    return get


def test_store_attach_and_negative_name_match(con):
    con.execute("INSERT INTO companies VALUES(?,?)", ("주식회사 예시기업", "https://example.com"))
    calls = []
    items = [{"companyName": "㈜예시기업"}, {"companyName": "예시기업 대리점"}]
    logos.attach(con, items)
    assert "logoUrl" not in items[0]
    result = logos.run(con, get=provider(calls))
    logos.attach(con, items)
    assert result["stored"] == 1
    assert items[0]["logoUrl"].startswith("/api/v1/company-logos/")
    assert "logoUrl" not in items[1]
    assert len(calls) == 3
    # 같은 기업의 후속 공고는 저장 로고를 재사용하며 외부 요청을 추가하지 않는다.
    assert logos.run(con, get=provider(calls))["attempted"] == 0
    assert len(calls) == 3
    print("baseline=0 stored=1 first_requests=3 repeat_requests=0")


def test_changed_homepage_does_not_reuse_old_logo(con):
    con.execute("INSERT INTO companies VALUES('예시기업','https://example.com')")
    logos.run(con, get=provider([]))
    con.execute("UPDATE companies SET homepage='https://example.org'")
    item = {"companyName": "예시기업"}
    logos.attach(con, [item])
    assert "logoUrl" not in item


def test_ambiguous_names_and_shared_group_homepages_are_excluded(con):
    con.executemany("INSERT INTO companies VALUES(?,?)", [
        ("예시기업", "https://example.com"), ("(주)예시기업", "https://example.org"),
        ("별도기업", "https://group.example.com"), ("다른계열사", "https://group.example.com"),
    ])
    calls = []
    result = logos.run(con, get=provider(calls))
    assert result["ambiguous"] == 3
    assert result["attempted"] == 0
    assert calls == []


def test_robots_denial_and_failure_cache(con):
    con.execute("INSERT INTO companies VALUES('예시기업','https://example.com')")
    calls = []
    get = provider(calls, robots="User-agent: *\nDisallow: /")
    result = logos.run(con, get=get, clock=lambda: 1000000)
    assert result["failed"] == 1
    assert len(calls) == 1
    assert logos.run(con, get=get, clock=lambda: 1000001)["attempted"] == 0
    assert logos.run(con, get=get, clock=lambda: 1000000 + 3601)["attempted"] == 1


def test_declared_homepage_cdn_checks_robots_and_rejects_html_as_image():
    calls = []
    def get(url, limit=logos.MAX_BYTES):
        calls.append(url)
        if url.endswith("robots.txt"):
            return 200, "text/plain", b"User-agent: *\nAllow: /", url
        return 200, "text/html", b'<img class="logo" src="https://other.example.com/logo.png">', url
    with pytest.raises(ValueError, match="사용 가능한 로고 없음"):
        logos.discover("https://example.com", get)
    assert calls.index("https://other.example.com/robots.txt") < calls.index("https://other.example.com/logo.png")


@pytest.mark.parametrize("url", ["file:///etc/passwd", "http://example.com", "https://user:pass@example.com", "https://example.com:8080", "https://service.local", "https://www.saramin.co.kr"])
def test_unsafe_urls_are_rejected(url):
    with pytest.raises(ValueError):
        logos.origin(url)


def test_mixed_public_private_dns_is_rejected(monkeypatch):
    monkeypatch.setattr(logos.socket, "getaddrinfo", lambda *a, **k: [
        (2, 1, 6, "", ("8.8.8.8", 443)), (2, 1, 6, "", ("127.0.0.1", 443)),
    ])
    with pytest.raises(ValueError, match="비공개 주소 차단"):
        logos.public_ip("example.com")


def test_batch_limit_and_png_normalization(con):
    con.executemany("INSERT INTO companies VALUES(?,?)", [("기업가", "https://example.com"), ("기업나", "https://example.org")])
    result = logos.run(con, get=provider([]), limit=1)
    assert result["attempted"] == result["stored"] == 1
    manifest = json.loads((logos.cache_dir(con) / "index.json").read_text(encoding="utf-8"))
    key = next(iter(manifest.values()))["hash"]
    with Image.open(logos.cache_dir(con) / f"{key}.png") as image:
        assert image.format == "PNG"
        assert max(image.size) <= 256


def test_logo_api_only_serves_normalized_cache(con, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main

    con.execute("INSERT INTO companies VALUES('예시기업','https://example.com')")
    logos.run(con, get=provider([]))
    item = {"companyName": "예시기업"}
    logos.attach(con, [item])
    monkeypatch.setattr(main, "DB_PATH", logos.cache_dir(con).parent / "jobs.db")
    client = TestClient(main.app)
    response = client.get(item["logoUrl"])
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert "immutable" in response.headers["cache-control"]
    assert response.content.startswith(b"\x89PNG")
    assert client.get("/api/v1/company-logos/index.json").status_code == 404
    assert client.get("/api/v1/company-logos/" + "0" * 64 + ".png").status_code == 404
    assert client.get("/api/v1/company-logos/..%2Fjobs.db").status_code == 404


def test_redirect_to_other_host_stops_before_second_request(monkeypatch):
    calls = []
    class Connection:
        def __init__(self, host, **kwargs):
            calls.append(host)
        def request(self, *args, **kwargs):
            pass
        def getresponse(self):
            return self
        status = 302
        def getheader(self, key):
            return "https://other.example.com/logo.png"
        def close(self):
            pass
    monkeypatch.setattr(logos, "PinnedHTTPS", Connection)
    monkeypatch.setattr(logos.net, "throttle", lambda url: None)
    with pytest.raises(ValueError, match="다른 호스트"):
        logos.fetch("https://example.com/logo.png")
    assert calls == ["example.com"]


def test_concurrent_run_is_rejected_and_lock_is_released(con):
    directory = logos.cache_dir(con)
    directory.mkdir()
    with logos.cache_lock(directory), pytest.raises(OSError):
        logos.run(con, get=provider([]))
    assert logos.run(con, get=provider([]))["attempted"] == 0


def declared_posting(con, *, org="예시기업", declared_name="예시기업", source="demoday"):
    con.execute("CREATE TABLE IF NOT EXISTS postings(source TEXT, org TEXT, raw TEXT)")
    con.execute("INSERT INTO postings VALUES(?,?,?)", (source, org, json.dumps({
        "hiringOrganization": {"name": declared_name, "logo": "https://cdn.example.com/logo.png"},
    })))


def test_declared_logo_is_used_without_registered_homepage(con):
    declared_posting(con)
    calls = []
    assert logos.run(con, get=provider(calls))["stored"] == 1
    items = [{"companyName": "㈜예시기업"}]
    logos.attach(con, items)
    assert items[0]["logoUrl"].endswith(".png")
    assert len(calls) == 2
    assert all("cdn.example.com" in url for url in calls)


def test_declared_logo_requires_matching_company_and_supported_source(con):
    declared_posting(con, declared_name="다른기업")
    declared_posting(con, source="unknown")
    assert logos.posting_logos(con) == {}


def test_same_employer_logos_from_multiple_job_sites_remain_usable(con):
    con.execute('CREATE TABLE postings(source TEXT, org TEXT, raw TEXT)')
    for logo in ['https://board.catch.co.kr/Upload/Job/Company/CI/owner.png', 'https://clogo.saramin.co.kr/company/logo/owner.png']:
        con.execute('INSERT INTO postings VALUES(?,?,?)', ('work24', '예시기업', json.dumps({'employerBranding': {'name':'예시기업','logo':logo}})))
    assert logos.posting_logos(con)['예시기업'] == {'https://clogo.saramin.co.kr/company/logo/owner.png'}
    assert logos.run(con, get=provider([]))['stored'] == 1
    item = {'companyName':'예시기업'}
    logos.attach(con, [item])
    assert item.get('logoUrl')
    # 같은 출처에서 서로 다른 로고를 주장하면 여전히 자동 선택하지 않는다.
    con.execute('INSERT INTO postings VALUES(?,?,?)', ('work24', '예시기업', json.dumps({'employerBranding': {'name':'예시기업','logo':'https://clogo.saramin.co.kr/company/logo/other.png'}})))
    assert len(logos.posting_logos(con)['예시기업']) > 1
    item = {'companyName':'예시기업'}
    logos.attach(con, [item])
    assert not item.get('logoUrl')
    assert logos.run(con, get=provider([]))["attempted"] == 0


def test_verified_cache_can_be_exported_as_web_assets(con, tmp_path):
    declared_posting(con)
    logos.run(con, get=provider([]))
    web = tmp_path / "web"
    assert logos.export_static(con, web) == 1
    index = web / "src/features/job-posting/data/source-company-logos.json"
    entry = json.loads(index.read_text(encoding="utf-8"))[0]
    assert entry["name"] == "예시기업"
    assert (web / "public" / entry["src"].lstrip("/")).is_file()
    display = json.loads(index.with_name('source-company-logo-assets.json').read_text(encoding='utf-8'))
    assert display == [{'name': entry['name'], 'src': entry['src']}]


def test_source_english_name_uses_existing_posting_display_name(con):
    declared_posting(con, org="예시기업(Example)", declared_name="예시기업(Example)")
    assert "예시기업" in logos.posting_logos(con)
    logos.run(con, get=provider([]))
    items = [{"companyName": "예시기업"}]
    logos.attach(con, items)
    assert "logoUrl" in items[0]


def test_english_alias_difference_does_not_hide_verified_logo_but_branch_does(con):
    declared_posting(con, org='한화그룹', declared_name='한화그룹 (Hanwha)')
    declared_posting(con, org='예시기업', declared_name='예시기업(대리점)')
    found = logos.posting_logos(con)
    assert '한화그룹' in found
    assert '예시기업' not in found
    assert logos.run(con, get=provider([]))['stored'] == 1
    item = {'companyName':'한화그룹'}
    logos.attach(con, [item])
    assert item.get('logoUrl')


def test_current_original_employer_logo_precedes_older_aggregator_copy(con):
    con.execute('CREATE TABLE postings(source TEXT, org TEXT, raw TEXT)')
    for evidence, logo in [('https://demoday.co.kr/recruits/123','old.png'), ('https://www.wanted.co.kr/wd/456','current.png')]:
        con.execute('INSERT INTO postings VALUES(?,?,?)', ('work24', '예시기업', json.dumps({'employerBranding': {
            'name':'예시기업','evidenceUrl':evidence,'logo':'https://static.wanted.co.kr/images/wdes/'+logo}})))
    assert logos.posting_logos(con)['예시기업'] == {'https://static.wanted.co.kr/images/wdes/current.png'}
    assert logos.run(con, get=provider([]))['stored'] == 1
    item = {'companyName':'예시기업'}
    logos.attach(con, [item])
    assert item.get('logoUrl')


def test_latest_logo_revision_requires_same_verified_source_company_identity(con):
    con.execute('CREATE TABLE postings(source TEXT, org TEXT, raw TEXT)')
    for revision, logo in [(100,'old.png'),(200,'current.png')]:
        con.execute('INSERT INTO postings VALUES(?,?,?)', ('work24','예시기업',json.dumps({'employerBranding': {
            'name':'예시기업','logo':'https://static.wanted.co.kr/images/wdes/'+logo,
            'evidenceUrl':'https://www.wanted.co.kr/wd/'+str(revision),'sourceCompanyId':'wanted:1','checkedAt':revision}})))
    assert logos.posting_logos(con)['예시기업'] == {'https://static.wanted.co.kr/images/wdes/current.png'}
    con.execute('INSERT INTO postings VALUES(?,?,?)', ('work24','예시기업',json.dumps({'employerBranding': {
        'name':'예시기업','logo':'https://static.wanted.co.kr/images/wdes/other.png',
        'evidenceUrl':'https://www.wanted.co.kr/wd/300','sourceCompanyId':'wanted:2','checkedAt':300}})))
    assert len(logos.posting_logos(con)['예시기업']) > 1


def test_declared_public_asset_with_unavailable_robots_is_allowed():
    def get(url, limit=logos.MAX_BYTES):
        if url.endswith("robots.txt"):
            return 403, "application/xml", b"AccessDenied", url
        return 200, "image/png", png(), url
    data, _ = logos.download_declared_logo("https://static.wanted.co.kr/images/company.png", get)
    assert data.startswith(b"\x89PNG")
    # 홈페이지 탐색에서는 채용 플랫폼을 공식 기업 홈페이지로 쓰지 않는다.
    with pytest.raises(ValueError):
        logos.origin("https://static.wanted.co.kr")


def test_declared_logo_does_not_bypass_image_access_denial():
    def get(url, limit=logos.MAX_BYTES):
        if url.endswith("robots.txt"):
            return 404, "text/plain", b"", url
        return 403, "image/png", png(), url
    with pytest.raises(ValueError, match="로고 이미지 없음"):
        logos.download_declared_logo("https://cdn.example.com/logo.png", get)


def test_svg_removes_executable_content_and_external_references():
    data = logos.sanitize_svg(b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><foreignObject/><path d="M0 0" fill="#123456"/><use href="https://example.com/a"/><style>@import "https://example.com";</style></svg>')
    assert b"onload" not in data and b"script" not in data
    assert b"foreignObject" not in data and b"https://example.com" not in data
    assert b"#123456" in data
    with pytest.raises(ValueError):
        logos.sanitize_svg(b'<!DOCTYPE svg [<!ENTITY data "unsafe">]><svg/>')


def test_svg_is_stored_and_served_with_restricted_content_policy(con, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main
    declared_posting(con)
    def get(url, limit=logos.MAX_BYTES):
        if url.endswith("robots.txt"):
            return 404, "text/plain", b"", url
        return 200, "image/svg+xml", b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>', url
    assert logos.run(con, get=get)["stored"] == 1
    item = {"companyName": "예시기업"}
    logos.attach(con, [item])
    assert item["logoUrl"].endswith(".svg")
    monkeypatch.setattr(main, "DB_PATH", logos.cache_dir(con).parent / "jobs.db")
    response = TestClient(main.app).get(item["logoUrl"])
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("image/svg+xml")
    assert "sandbox" in response.headers["content-security-policy"]


def test_alio_ci_url_is_derived_from_official_institution_report():
    def get(url, limit=logos.MAX_BYTES):
        assert "apbaId=C1051" in url
        return 200, "text/html", b"<img v-bind:src=\"getImgPath('2026082710465299', 'logo.jpg')\">", url
    url = logos.alio_ci_url('<a href="https://alio.go.kr/item/itemReportTerm.do?apbaId=C1051">report</a>', get)
    assert url == "https://alio.go.kr/upload/report/2026/08/27/2026082710465299/logo.jpg"


def test_institution_logo_requires_alio_file_host_and_matching_name(con):
    con.execute("CREATE TABLE postings(source TEXT, org TEXT, raw TEXT)")
    con.executemany("INSERT INTO postings VALUES('alio_web',?,?)", [
        ("기관가", json.dumps({"employerName": "기관가", "employerLogo": "https://alio.go.kr/upload/report/2026/logo.png"})),
        ("기관나", json.dumps({"employerName": "기관나", "employerLogo": "https://example.com/upload/report/logo.png"})),
        ("기관다", json.dumps({"employerName": "다른기관", "employerLogo": "https://alio.go.kr/upload/report/logo.png"})),
    ])
    assert set(logos.posting_logos(con)) == {"기관가"}


def test_disallowed_institution_source_is_counted_without_stopping_collection(con, monkeypatch):
    con.execute("CREATE TABLE postings(source TEXT, source_id TEXT, org TEXT, url TEXT, raw TEXT, last_seen TEXT)")
    con.execute("INSERT INTO postings VALUES('alio_web','1','기관가',NULL,'{}','2026-10-28')")
    def blocked(url):
        raise logos.net.Disallowed("blocked")
    monkeypatch.setattr(logos.net, "get", blocked)
    assert logos.enrich_employers(con) == {"attempted": 1, "stored": 0, "failed": 1}


def test_structured_new_source_logo_requires_exact_employer_identity(con):
    declared_posting(con, source="new_source")
    assert logos.posting_logos(con) == {}
    raw = {"@type": "JobPosting", "hiringOrganization": {"name": "예시기업", "logo": {"@type": "ImageObject", "url": "https://cdn.example.com/logo.png"}}}
    con.execute("UPDATE postings SET raw=?", (json.dumps(raw),))
    assert logos.run(con, get=provider([]))["stored"] == 1
    item = {"companyName": "예시기업"}
    logos.attach(con, [item])
    assert item["logoUrl"].endswith(".png")


def test_new_companies_continue_in_next_batch_and_reuse_for_new_postings(con):
    con.executemany("INSERT INTO companies VALUES(?,?)", [(f"기업{i:02d}", f"https://company{i}.example.com") for i in range(25)])
    calls = []
    first = logos.run(con, get=provider(calls), limit=20, clock=lambda: 1000000)
    second = logos.run(con, get=provider(calls), limit=20, clock=lambda: 1000001)
    assert (first["stored"], second["stored"]) == (20, 5)
    items = [{"companyName": f"기업{i:02d}"} for i in range(25)]
    logos.attach(con, items)
    assert all(item.get("logoUrl") for item in items)
    before = len(calls)
    assert logos.run(con, get=provider(calls), clock=lambda: 1000002)["attempted"] == 0
    assert len(calls) == before
    print("new_companies=25 first_batch=20 second_batch=5 attached=25 repeat_requests=0")


def test_failed_institutions_do_not_starve_following_institutions(con, monkeypatch):
    con.execute("CREATE TABLE postings(source TEXT, source_id TEXT, org TEXT, url TEXT, raw TEXT, last_seen TEXT)")
    con.executemany("INSERT INTO postings VALUES('alio_web',?,?,NULL,'{}','2026-10-28')", [(str(i), f"기관{i}") for i in range(3)])
    calls = []
    def blocked(url):
        calls.append(url)
        raise logos.net.Disallowed("blocked")
    monkeypatch.setattr(logos.net, "get", blocked)
    assert logos.enrich_employers(con, limit=2, clock=lambda: 1000000)["failed"] == 2
    assert logos.enrich_employers(con, limit=2, clock=lambda: 1000001)["failed"] == 1
    assert len(calls) == 3
    assert logos.enrich_employers(con, limit=2, clock=lambda: 1003602)["attempted"] == 2


def test_logo_worker_recovers_after_batch_failure_and_stops(con):
    import threading
    database = logos.cache_dir(con).parent / "jobs.db"
    done = threading.Event()
    calls = []
    def collect(connection, **kwargs):
        calls.append(kwargs)
        if len(calls) == 1:
            raise OSError("temporary")
        done.set()
    worker = logos.LogoWorker(connect=lambda: sqlite3.connect(database), collect=collect, interval=0.01)
    try:
        assert done.wait(timeout=2)
        assert len(calls) >= 2
        assert calls[0] == {"limit": 20, "budget": 30}
    finally:
        worker.close()
    assert not worker.thread.is_alive()


def test_running_worker_collects_company_added_after_start(con):
    import threading
    database = logos.cache_dir(con).parent / "jobs.db"
    con.execute("INSERT INTO companies VALUES('기존기업','https://old.example.com')")
    con.commit()
    first = threading.Event()
    new = threading.Event()
    calls = []
    def collect(connection, **kwargs):
        logos.run(connection, get=provider(calls), **kwargs)
        manifest = logos.read_manifest(logos.cache_dir(connection))
        if manifest.get("기존기업", {}).get("hash"):
            first.set()
        if manifest.get("새기업", {}).get("hash"):
            new.set()
    worker = logos.LogoWorker(connect=lambda: sqlite3.connect(database), collect=collect, interval=0.01)
    try:
        assert first.wait(timeout=2)
        con.execute("INSERT INTO companies VALUES('새기업','https://new.example.com')")
        con.commit()
        assert new.wait(timeout=2)
        item = {"companyName": "새기업"}
        logos.attach(con, [item])
        assert item["logoUrl"].endswith(".png")
        assert len(calls) == 6
    finally:
        worker.close()


def test_rallit_uses_company_logo_not_representative_banner(con):
    con.execute("CREATE TABLE postings(source TEXT,org TEXT,raw TEXT)")
    con.execute("INSERT INTO postings VALUES('rallit','예시기업',?)", (json.dumps({"companyName":"예시기업","companyRepresentativeImage":"https://cdn.example.com/banner.png"}),))
    assert logos.posting_logos(con) == {}
    con.execute("UPDATE postings SET raw=?", (json.dumps({"companyName":"예시기업","companyLogo":"https://cdn.example.com/logo.png"}),))
    assert logos.run(con,get=provider([]))["stored"] == 1
    item={"companyName":"예시기업"}
    logos.attach(con,[item])
    assert item.get("logoUrl")


def test_employment_is_saved_even_if_institution_logo_cannot_be_read(con, monkeypatch):
    con.execute("CREATE TABLE postings(source TEXT, source_id TEXT, org TEXT, url TEXT, raw TEXT, last_seen TEXT)")
    con.execute("INSERT INTO postings VALUES('alio_web','1','예시기관',NULL,'{}','2026-10-28')")
    class Response:
        text = '<h2>예시기관</h2><table><tr><th>고용형태</th><td>정규직</td><th>채용구분</th><td>신입</td></tr></table>'
        def raise_for_status(self):
            pass
    monkeypatch.setattr(logos.net, 'get', lambda url: Response())
    def no_ci(text):
        raise ValueError('CI 없음')
    monkeypatch.setattr(logos, 'alio_ci_url', no_ci)
    assert logos.enrich_employers(con)['failed'] == 1
    raw = json.loads(con.execute('SELECT raw FROM postings').fetchone()[0])
    assert raw['hireTypeNmLst'] == '정규직'
    assert raw['recrutSeNm'] == '신입'


@pytest.mark.parametrize("fetcher", [logos.fetch, logos.fetch_once])
@pytest.mark.parametrize("path", ["/로고 파일.jpg", "/%EB%A1%9C%EA%B3%A0%20%ED%8C%8C%EC%9D%BC.jpg"])
def test_logo_http_keeps_non_ascii_paths_encoded(monkeypatch, fetcher, path):
    requests = []
    class Response:
        status = 200
        def getheader(self, name, default=None):
            return "image/png" if name == "Content-Type" else default
        def read(self, size):
            return png()
    class Connection:
        def __init__(self, *args, **kwargs):
            pass
        def request(self, method, target, **kwargs):
            target.encode("ascii")
            assert " " not in target
            requests.append(target)
        def getresponse(self):
            return Response()
        def close(self):
            pass
    monkeypatch.setattr(logos, "PinnedHTTPS", Connection)
    monkeypatch.setattr(logos.net, "throttle", lambda *args: None)
    assert fetcher("https://alio.go.kr" + path)[0] == 200
    assert requests == ["/%EB%A1%9C%EA%B3%A0%20%ED%8C%8C%EC%9D%BC.jpg"]


def test_logo_request_target_preserves_reserved_escapes():
    assert logos.request_target("https://example.com/a%2Fb%2520c.png?q=한 글&x=%26") == "/a%2Fb%2520c.png?q=%ED%95%9C%20%EA%B8%80&x=%26"


def test_failed_declared_logo_falls_back_to_verified_homepage(con):
    con.execute("CREATE TABLE postings(source TEXT, org TEXT, raw TEXT)")
    con.execute("INSERT INTO companies VALUES('예시기업','https://example.com')")
    con.execute("INSERT INTO postings VALUES('demoday','예시기업',?)", (json.dumps({'hiringOrganization':{'name':'예시기업','logo':'https://cdn.example.com/broken.png'}}),))
    directory = logos.cache_dir(con)
    directory.mkdir(parents=True)
    (directory / 'index.json').write_text(json.dumps({'예시기업':{'failed':True,'kind':'posting','identity':'https://cdn.example.com/broken.png','checked':100}}),encoding='utf-8')
    calls = []
    assert logos.run(con, get=provider(calls), clock=lambda:101)['stored'] == 1
    assert not any('broken.png' in url for url in calls)
    item = {'companyName':'예시기업'}
    logos.attach(con,[item])
    assert item.get('logoUrl')


def test_failed_direct_and_homepage_do_not_alternate_forever(con):
    con.execute("CREATE TABLE postings(source TEXT, org TEXT, raw TEXT)")
    con.execute("INSERT INTO companies VALUES('예시기업','https://example.com')")
    con.execute("INSERT INTO postings VALUES('demoday','예시기업',?)", (json.dumps({'hiringOrganization':{'name':'예시기업','logo':'https://cdn.example.com/broken.png'}}),))
    calls = []
    def get(url, limit=logos.MAX_BYTES):
        calls.append(url)
        if url.endswith('/robots.txt'):
            return 200,'text/plain',b'User-agent: *\nAllow: /',url
        if url == 'https://example.com':
            return 200,'text/html',b'<img class="logo" src="/logo.png">',url
        return 404,'text/plain',b'',url
    assert logos.run(con,get=get,clock=lambda:1000000)['failed'] == 1
    assert logos.run(con,get=get,clock=lambda:1000001)['failed'] == 1
    count = len(calls)
    assert logos.run(con,get=get,clock=lambda:1000002)['attempted'] == 0
    assert len(calls) == count
    assert logos.run(con,get=get,clock=lambda:1003602)['attempted'] == 1
    item = {'companyName':'예시기업'}
    logos.attach(con,[item])
    assert not item.get('logoUrl')


def test_logo_image_stage_runs_after_evidence_stage_error(con, monkeypatch):
    from collector import employer_homepages
    calls = []
    def failed(*args, **kwargs):
        raise OSError('temporary upstream failure')
    monkeypatch.setattr(logos,'enrich_employers',failed)
    monkeypatch.setattr(employer_homepages,'discover',failed)
    def image_stage(*args, **kwargs):
        calls.append(True)
        return {'attempted':1,'stored':1,'failed':0,'ambiguous':0}
    monkeypatch.setattr(logos,'_run',image_stage)
    result = logos.run(con)
    assert calls == [True]
    assert result['stored'] == 1
    assert result['sourceEvidence']['failed'] == 1


def test_visible_logo_priority_does_not_starve_unvisited_companies(con):
    import threading
    database=logos.cache_dir(con).parent/'jobs.db'
    entered=threading.Event()
    release=threading.Event()
    completed=threading.Event()
    calls=[]
    def collect(connection, **kwargs):
        calls.append(kwargs)
        if len(calls)==1:
            entered.set()
            assert release.wait(2)
        if len(calls)>=3:
            completed.set()
    worker=logos.LogoWorker(connect=lambda:sqlite3.connect(database),collect=collect,interval=.01)
    try:
        assert entered.wait(2)
        worker.request(['화면기업'])
        release.set()
        assert completed.wait(2)
        assert calls[1]['names']=={'화면기업'}
        assert 'names' not in calls[2]
    finally:
        release.set()
        worker.close()


def test_original_branding_is_reused_and_does_not_erase_other_raw(tmp_path):
    from collector import db
    con=sqlite3.connect(tmp_path/'jobs.db')
    con.executescript(db.SCHEMA)
    db.upsert(con,'work24','1','채용','예시기업','https://jobs.example.com/1',raw={'applicationResolution':{'status':'resolved'},'employmentType':'CONTRACTOR'})
    con.commit()
    calls=[]
    def read(url):
        assert not con.in_transaction
        calls.append(url)
        payload={'@type':'JobPosting','hiringOrganization':{'name':'예시기업','logo':'https://cdn.example.com/logo.png'}}
        return ('<script type="application/ld+json">'+json.dumps(payload)+'</script>').encode(),url
    try:
        assert logos.enrich_branding(con,read=read)['stored']==1
        raw=json.loads(con.execute('SELECT raw FROM postings').fetchone()[0])
        assert raw['applicationResolution']['status']=='resolved'
        assert raw['employmentType']=='CONTRACTOR'
        assert logos.posting_logos(con)['예시기업']=={'https://cdn.example.com/logo.png'}
        assert logos.enrich_branding(con,read=read)['attempted']==0
        assert len(calls)==1
        assert logos.run(con,get=provider([]))['stored']==1
        item={'companyName':'예시기업'}
        logos.attach(con,[item])
        assert item.get('logoUrl')
    finally:con.close()


def test_original_branding_failure_does_not_starve_other_company(tmp_path):
    from collector import db
    con=sqlite3.connect(tmp_path/'jobs.db')
    con.executescript(db.SCHEMA)
    for sid in ['1','2']:
        db.upsert(con,'work24',sid,'채용','기업'+sid,'https://jobs.example.com/'+sid)
    con.commit()
    calls=[]
    def read(url):
        calls.append(url)
        raise PermissionError('robots denied')
    try:
        assert logos.enrich_branding(con,read=read,limit=1,clock=lambda:100)['failed']==1
        assert logos.enrich_branding(con,read=read,limit=1,clock=lambda:101)['failed']==1
        assert len(set(calls))==2
        assert logos.enrich_branding(con,read=read,clock=lambda:102)['attempted']==0
    finally:con.close()


def test_many_jobs_for_unavailable_company_do_not_block_other_companies(tmp_path):
    from collector import db
    con = sqlite3.connect(tmp_path / 'jobs.db')
    con.executescript(db.SCHEMA)
    for sid, org in [('1','기업가'),('2','기업가'),('3','기업가'),('4','기업나')]:
        db.upsert(con,'work24',sid,'채용',org,'https://jobs.example.com/'+sid)
    con.commit()
    calls = []
    def read(url):
        calls.append(url)
        raise ValueError('원문 로고 미등록')
    try:
        for _ in range(3):
            assert logos.enrich_branding(con, limit=1, read=read, clock=lambda:1000000)['attempted'] == 1
        assert calls == ['https://jobs.example.com/1','https://jobs.example.com/2','https://jobs.example.com/4']
    finally:
        con.close()


def test_logo_robots_request_preserves_actual_www_host():
    calls=[]
    data,_=logos.download_declared_logo('https://www.example.com/logo.png',provider(calls))
    assert data.startswith(b'\x89PNG')
    assert calls[0]=='https://www.example.com/robots.txt'
    assert 'https://example.com/robots.txt' not in calls
    requests=[]
    def request(url, limit):
        requests.append(url)
        if url.endswith('/robots.txt'):
            return 200,'text/plain',b'User-agent: *\nAllow: /',None
        return 200,'text/html',b'<h1>Company</h1>',None
    logos.homepage_page('https://www.example.com',['Company'],request=request)
    assert requests==['https://www.example.com/robots.txt','https://www.example.com']


def test_verified_greeting_asset_host_is_not_platform_logo():
    assert logos.origin('https://opening-attachments.greetinghr.com/company/logo.png',asset=True)=='https://opening-attachments.greetinghr.com'
    for url in ['https://www.greetinghr.com/logo.png','https://tenant.career.greetinghr.com/logo.png','https://opening-attachments.greetinghr.com.evil.test/logo.png']:
        with pytest.raises(ValueError):logos.origin(url,asset=True)


def test_mislabeled_company_cdn_png_is_decoded_but_html_is_rejected():
    def get(url, limit=logos.MAX_BYTES):
        if url.endswith('/robots.txt'):
            return 200,'text/plain',b'User-agent: *\nAllow: /',url
        return 200,'multipart/form-data',png(),url
    assert logos.download_declared_logo('https://opening-attachments.greetinghr.com/logo.png',get)[0].startswith(b'\x89PNG')
    assert not logos.logo_media_type('multipart/form-data',b'<html>not an image</html>')
    assert not logos.logo_media_type('text/html',png())


def test_home_brand_svg_symbol_is_preferred_over_article_certification_logo():
    html='<a href="./" data-framer-name="logo"><div><div><div><svg viewBox="0 0 132 33"><use href="#brand"/></svg></div></div></div></a><svg style="display:none"><symbol id="brand"><path d="M0 0L10 10"/></symbol></svg><a href="https://news.example.com/article"><img alt="gartner_logo" src="https://cdn.example.com/certification.png"></a>'
    calls=[]
    data,_=logos.discover('https://example.com/',get=provider(calls,html=html),names=['Example'])
    assert data.startswith(b'<')
    assert b'path' in data
    assert not any('certification.png' in url for url in calls)


def test_article_partner_logo_is_not_used_as_company_brand():
    html='<a href="https://news.example.com/article"><img alt="partner_logo" src="https://cdn.example.com/partner.png"></a>'
    calls=[]
    data,_=logos.discover('https://example.com/',get=provider(calls,html=html))
    assert data.startswith(b'\x89PNG')
    assert not any('partner.png' in url for url in calls)


def test_root_slash_differences_do_not_make_same_employer_ambiguous(con):
    con.executemany('INSERT INTO companies VALUES(?,?)',[('예시기업','https://www.example.com'),('예시기업','https://www.example.com/')])
    assert logos.homepage_candidates(con)['예시기업']=={'https://www.example.com'}
    assert logos.run(con,get=provider([]))['stored']==1
    item={'companyName':'예시기업'}
    logos.attach(con,[item])
    assert item.get('logoUrl')


def test_inline_html_svg_becomes_valid_standalone_svg_image():
    from xml.etree import ElementTree
    data=logos.sanitize_svg(b'<svg viewBox="0 0 12 12"><path d="M0 0L12 12"/></svg>')
    root=ElementTree.fromstring(data)
    assert root.tag=='{http://www.w3.org/2000/svg}svg'
    assert root.find('{http://www.w3.org/2000/svg}path') is not None


def test_homepage_static_replace_is_followed_with_robots_check():
    calls=[]
    def request(url, limit):
        calls.append(url)
        if url.endswith('/robots.txt'):return 200,'text/plain',b'User-agent: *\nAllow: /',None
        if url=='https://www.example.com':return 200,'text/html',b'<script>location.replace("/home/");</script>',None
        assert url=='https://www.example.com/home/'
        return 200,'text/html',b'<h1>Employer</h1><img class="logo" src="/brand.png">',None
    body,final,_=logos.homepage_page('https://www.example.com',['Employer'],request=request)
    assert final=='https://www.example.com/home/'
    assert b'brand.png' in body
    assert calls.count('https://www.example.com/robots.txt')==2


def test_homepage_script_cannot_downgrade_to_http():
    def request(url, limit):
        if url.endswith('/robots.txt'):return 200,'text/plain',b'User-agent: *\nAllow: /',None
        return 200,'text/html',b'<script>location.replace("http://private.example.com/home");</script>',None
    with pytest.raises(ValueError):logos.homepage_page('https://www.example.com',['Employer'],request=request)


def test_reviewed_source_logo_is_reused_only_for_same_employer(tmp_path):
    from collector import db
    con=sqlite3.connect(tmp_path/'jobs.db')
    con.executescript(db.SCHEMA)
    db.upsert_company(con,'logo_registry','company:identity','예시기업',homepage='https://example.com',raw={'sourcePage':'https://example.com','logoEvidencePage':'https://profile.example.com/company','logoUrl':'https://cdn.example.com/logo.png'})
    con.commit()
    try:
        assert logos.run(con,get=provider([]))['stored']==1
        items=[{'companyName':'예시기업'},{'companyName':'예시기업대리점'}]
        logos.attach(con,items)
        assert items[0].get('logoUrl')
        assert 'logoUrl' not in items[1]
        db.upsert(con,'work24','2','새 공고','예시기업','https://jobs.example.com/new')
        con.commit()
        assert logos.enrich_branding(con,read=lambda url:pytest.fail('이미 확보한 기업의 공고를 다시 열지 않아야 함'))['attempted']==0
    finally:con.close()


def test_reviewed_logo_without_evidence_is_not_used(tmp_path):
    from collector import db
    con=sqlite3.connect(tmp_path/'jobs.db');con.executescript(db.SCHEMA)
    db.upsert_company(con,'logo_registry','bad','예시기업',homepage='https://example.com',raw={'logoUrl':'https://cdn.example.com/logo.png'})
    con.commit()
    try:assert logos.reviewed_logos(con)=={}
    finally:con.close()


def test_binary_octet_stream_requires_real_raster_signature():
    assert logos.logo_media_type('binary/octet-stream',png())
    assert not logos.logo_media_type('binary/octet-stream',b'<html>not a logo</html>')


def test_employer_logo_host_also_allows_its_robots_check():
    url = 'https://clogo.saramin.co.kr/company/logo/owner.png'
    calls = []
    def get(target, limit=logos.MAX_BYTES):
        logos.origin(target, asset=True)
        calls.append(target)
        return (200, 'text/plain', b'User-agent: *\nAllow: /', target) if target.endswith('/robots.txt') else (200, 'image/png', png(), target)
    body, final = logos.download_declared_logo(url, get)
    assert body.startswith(b'\x89PNG')
    assert final == url
    assert calls == ['https://clogo.saramin.co.kr/robots.txt', url]


def test_logo_worker_drains_remaining_evidence_without_regular_idle_wait():
    import threading
    calls = []
    completed = threading.Event()
    def collect(con, **kwargs):
        calls.append(kwargs)
        if len(calls) >= 2:
            completed.set()
        return {'attempted': 0, 'originalBranding': {'attempted': 1, 'stored': 1}}
    worker = logos.LogoWorker(connect=lambda: sqlite3.connect(':memory:'), collect=collect, interval=3600)
    try:
        assert completed.wait(3)
        assert len(calls) >= 2
    finally:
        worker.close()


@pytest.mark.parametrize("with_apply", [True, False])
def test_demoday_link_only_rows_recover_employer_evidence(tmp_path, monkeypatch, with_apply):
    from collector import db, posting_metadata
    con = sqlite3.connect(tmp_path / 'jobs.db')
    con.executescript(db.SCHEMA)
    previous = {'applicationResolution': {'status': 'resolved'},
                'employerBranding': {'name': '예시기업', 'url': 'https://employer.example.com/'}}
    if with_apply:
        previous['originalApplyUrl'] = 'https://www.wanted.co.kr/wd/123'
    db.upsert(con, 'demoday', '123', '채용', '예시기업', 'https://demoday.co.kr/recruits/123', raw=previous)
    con.commit()
    calls = []
    def read(source, sid, org):
        calls.append(sid)
        result = {'hiringOrganization': {'name': org, 'logo': 'https://cdn.example.com/logo.png', 'url': 'https://employer.example.com/'}}
        if with_apply:
            result['originalApplyUrl'] = previous['originalApplyUrl']
        return result
    monkeypatch.setattr(posting_metadata, 'read', read)
    try:
        assert logos.enrich_employers(con)['stored'] == 1
        raw = json.loads(con.execute('SELECT raw FROM postings').fetchone()[0])
        assert raw['applicationResolution'] == previous['applicationResolution']
        assert logos.posting_logos(con)['예시기업'] == {'https://cdn.example.com/logo.png'}
        assert logos.homepage_candidates(con)['예시기업'] == {'https://employer.example.com'}
        assert logos.enrich_employers(con)['attempted'] == 0
        assert calls == ['123']
    finally:
        con.close()



def test_previous_placeholder_url_does_not_block_real_logo_discovery(con):
    con.execute('CREATE TABLE postings(source TEXT, org TEXT, raw TEXT)')
    raw = {'employerBranding': {'name':'예시기업', 'logo':'https://www.wanted.co.kr/wd/None'}}
    con.execute('INSERT INTO postings VALUES(?,?,?)',('work24','예시기업',json.dumps(raw)))
    assert logos.posting_logos(con) == {}
