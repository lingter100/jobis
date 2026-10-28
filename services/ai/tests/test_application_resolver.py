"""지원처 공통 추적: 임의 신규 기업·기존 행·다단계·제한·재검증 경계."""

import json
import sqlite3

import pytest

from collector import application_resolver as resolver
from collector import db


def reader(pages):
    calls = []

    def read(url):
        calls.append(url)
        value = pages[url]
        if isinstance(value, Exception):
            raise value
        return value.encode(), url

    return read, calls


def test_new_company_work24_catch_employer_chain_without_registry():
    start = "https://www.work24.go.kr/details?id=123"
    middle = "https://www.catch.co.kr/NCS/RecruitInfoDetails/123"
    target = "https://new-employer.example.com/jobs/abc"
    read, calls = reader(
        {
            start: f"<h1>새로운기업</h1><a onclick=\"f_goMove('{middle}');\">채용사이트 바로가기</a>",
            middle: '<h1>새로운기업</h1><script>K.ApplyURL="https:\\u002F\\u002Fnew-employer.example.com\\u002Fjobs\\u002Fabc";</script>',
            target: "<h1>개발자 채용</h1><button>지원하기</button>",
        }
    )
    result = resolver.resolve(start, "새로운기업", read=read, clock=lambda: 10)
    assert result["targetUrl"] == target and result["status"] == "resolved"
    assert calls == [start, middle, target] and result["chain"] == calls


def test_demoday_serialized_native_application_url():
    body = b'<h1>Example</h1><script>{\\"application_url\\":\\"https://employer.example.com/jobs/22\\"}</script>'
    assert resolver.candidates(body, "https://demoday.co.kr/recruits/9") == ["https://employer.example.com/jobs/22"]


def test_platform_closed_offline_and_ambiguous_are_distinct():
    url = "https://demoday.co.kr/recruits/1"
    read, _ = reader(
        {
            url: '<h1>Example</h1><a href="https://www.wanted.co.kr/wd/2">지원하기</a>',
            "https://www.wanted.co.kr/wd/2": "<h1>Example 채용</h1>",
        }
    )
    assert resolver.resolve(url, "Example", read=read)["status"] == "platform"
    for body, status in [
        ("<h1>지원서 접수가 마감되었습니다.</h1>", "closed"),
        ("<h1>Example</h1>접수방법 방문 또는 전자우편", "offline"),
        ("<h1>다른기업</h1>", "review"),
        (
            '<h1>Example</h1><a href="https://one.example.com/jobs/1">지원하기</a><a href="https://two.example.com/jobs/2">지원하기</a>',
            "review",
        ),
    ]:
        read, _ = reader({url: body})
        assert resolver.resolve(url, "Example", read=read)["status"] == status


@pytest.mark.parametrize(
    "url",
    [
        "http://employer.example.com/jobs/1",
        "https://127.0.0.1/jobs/1",
        "https://169.254.169.254/a",
        "https://user:password@example.com/jobs/1",
        "https://example.local/jobs/1",
        "https://example.com:8443/jobs/1",
        "https://example.com/\nfoo",
    ],
)
def test_unsafe_urls_are_rejected(url):
    with pytest.raises(ValueError):
        resolver.public_url(url)


def test_redirect_to_private_address_is_rejected_before_request(monkeypatch):
    resolver._ROBOTS.clear()
    calls = []

    def once(url, limit=0):
        calls.append(url)
        if url.endswith("robots.txt"):
            return 404, b"", None
        return 302, b"", "https://127.0.0.1/private"

    monkeypatch.setattr(resolver, "_once", once)
    with pytest.raises(ValueError):
        resolver.page("https://public.example.com/jobs/1")
    assert calls == ["https://public.example.com/robots.txt", "https://public.example.com/jobs/1"]


def test_robots_denial_is_preserved(monkeypatch):
    resolver._ROBOTS.clear()
    calls = []

    def once(url, limit=0):
        calls.append(url)
        return 200, b"User-agent: *\nDisallow: /jobs", None

    monkeypatch.setattr(resolver, "_once", once)
    with pytest.raises(PermissionError):
        resolver.page("https://public.example.com/jobs/1")
    assert len(calls) == 1


def test_existing_rows_are_backfilled_without_overwriting_other_raw(tmp_path):
    con = sqlite3.connect(tmp_path / "jobs.db")
    con.executescript(db.SCHEMA)
    db.upsert(con, "work24", "123", "Hiring", "Example", "https://www.work24.go.kr/jobs/123", raw={"unchanged": "keep"})
    con.commit()
    read, calls = reader(
        {
            "https://www.work24.go.kr/jobs/123": '<h1>Example</h1><a href="https://employer.example.com/jobs/9">지원하기</a>',
            "https://employer.example.com/jobs/9": "<h1>Hiring</h1>",
        }
    )
    assert resolver.collect(con, read=read, clock=lambda: 100)["resolved"] == 1
    data = json.loads(con.execute("SELECT raw FROM postings").fetchone()[0])
    assert data["unchanged"] == "keep"
    assert resolver.destination(data, "old") == "https://employer.example.com/jobs/9"
    assert resolver.collect(con, read=read, clock=lambda: 101)["checked"] == 0
    assert resolver.collect(con, read=read, clock=lambda: 100 + 86401)["checked"] == 1
    assert resolver.revision(con).exists() and len(calls) == 4
    con.close()


def test_failure_and_retry_do_not_become_a_fake_direct_link(tmp_path):
    con = sqlite3.connect(tmp_path / "jobs.db")
    con.executescript(db.SCHEMA)
    db.upsert(con, "demoday", "1", "Hiring", "Example", "https://demoday.co.kr/recruits/1")
    con.commit()
    read, _calls = reader({"https://demoday.co.kr/recruits/1": PermissionError()})
    assert resolver.collect(con, read=read, clock=lambda: 100)["deferred"] == 1
    data = json.loads(con.execute("SELECT raw FROM postings").fetchone()[0])
    assert data["applicationResolution"]["status"] == "blocked"
    assert resolver.destination(data, "original") == "original"
    assert resolver.collect(con, read=read, clock=lambda: 3599)["checked"] == 0
    assert resolver.collect(con, read=read, clock=lambda: 3701)["checked"] == 1
    con.close()


def test_loop_and_homepage_only_are_not_confirmed():
    first = "https://demoday.co.kr/recruits/1"
    second = "https://www.catch.co.kr/NCS/RecruitInfoDetails/2"
    read, _ = reader(
        {
            first: f'<h1>Example</h1><a href="{second}">지원하기</a>',
            second: f'<h1>Example</h1><script>K.ApplyURL="{first}";</script>',
        }
    )
    assert resolver.resolve(first, "Example", read=read)["status"] == "error"
    read, _ = reader(
        {
            first: '<h1>Example</h1><a href="https://employer.example.com/">지원하기</a>',
            "https://employer.example.com/": "<h1>Example</h1>",
        }
    )
    assert resolver.resolve(first, "Example", read=read)["status"] == "review"


def test_tracking_duplicates_are_one_destination():
    body = '<h1>Example</h1><script>{"application_url":"https://www.wanted.co.kr/wd/99"}</script><a href="https://www.wanted.co.kr/wd/99?client_id=tracking">지원하기</a>'.encode()
    assert resolver.candidates(body, "https://demoday.co.kr/recruits/7") == ["https://www.wanted.co.kr/wd/99"]


def test_alio_homepage_is_not_misreported_as_job_detail():
    first = "https://job.alio.go.kr/recruitview.do?idx=1"
    home = "https://hospital.example.com/"
    read, _ = reader(
        {
            first: f'<h2>Example</h2><p class="infoLink">공고 URL : <a href="{home}">{home}</a></p>',
            home: "<h1>Example</h1>",
        }
    )
    assert resolver.resolve(first, "Example", read=read)["status"] == "review"


def test_priority_worker_wakes_for_visible_existing_rows(tmp_path, monkeypatch):
    import threading

    event = threading.Event()
    seen = []

    def collect(con, **kwargs):
        seen.append(kwargs.get("ids"))
        if kwargs.get("ids") == {17}:
            event.set()

    monkeypatch.setattr(resolver, "collect", collect)
    worker = resolver.ResolverWorker(connect=lambda: sqlite3.connect(tmp_path / "worker.db"), interval=1000)
    try:
        worker.request([17])
        assert event.wait(2)
    finally:
        worker.close()


def test_preview_reuses_common_result_for_any_source_without_logo(tmp_path):
    from app.public_preview import Preview

    preview = Preview("https://public.example.com", tmp_path / "preview.db", reader=lambda *args: {})
    try:
        with preview.connect() as con:
            db.upsert(
                con,
                "public_resolution",
                "group:new-123-1",
                "개발자",
                "새기업",
                "https://www.work24.go.kr/a",
                raw={
                    "applicationResolution": {
                        "version": resolver.VERSION,
                        "status": "resolved",
                        "targetUrl": "https://new-employer.example.com/jobs/123",
                        "checkedAt": 1,
                    }
                },
            )
            con.commit()
        item = {
            "id": "group:new-123",
            "companyName": "새기업",
            "title": "개발자",
            "employmentTypes": ["경력"],
            "positions": [
                {
                    "id": "group:new-123-1",
                    "name": "개발자",
                    "employmentTypes": ["경력"],
                    "employmentType": "경력",
                    "applyUrl": "https://www.work24.go.kr/a",
                }
            ],
        }
        result = preview.overlay(item)
        assert result["applyUrl"] == "https://new-employer.example.com/jobs/123"
        assert result["employmentTypes"] == ["경력"]
    finally:
        preview.close()


def test_structured_employer_mismatch_cannot_be_overridden_by_other_page_text():
    url = "https://demoday.co.kr/recruits/1"
    data = {"@type": "JobPosting", "hiringOrganization": {"name": "Different"}}
    read, calls = reader(
        {
            url: '<h1>Example recommendations</h1><script type="application/ld+json">'
            + json.dumps(data)
            + '</script><a href="https://employer.example.com/jobs/1">지원하기</a>'
        }
    )
    assert resolver.resolve(url, "Example", read=read)["status"] == "review"
    assert len(calls) == 1


def test_malformed_cached_resolution_is_rechecked_not_trusted():
    for value in [
        {
            "version": resolver.VERSION,
            "status": "resolved",
            "checkedAt": "bad",
            "targetUrl": "https://example.com/jobs/1",
        },
        {"version": resolver.VERSION, "status": "made_up", "checkedAt": 1},
    ]:
        assert resolver.stored({"applicationResolution": value}) is None
        assert resolver.destination({"applicationResolution": value}, "original") == "original"
