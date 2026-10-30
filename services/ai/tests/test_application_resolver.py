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
    assert resolver.collect(con, read=read, clock=lambda: 159)["checked"] == 0
    assert resolver.collect(con, read=read, clock=lambda: 161)["checked"] == 1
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


def test_explicit_source_address_survives_target_access_limit():
    first = "https://www.catch.co.kr/NCS/RecruitInfoDetails/1"
    target = "https://employer.example.com/jobs/123"
    read, calls = reader({first: f'<h1>Example</h1><script>K.ApplyURL="{target}";</script>', target: PermissionError()})
    result = resolver.resolve(first, "Example", read=read)
    assert result["status"] == "located" and result["targetUrl"] == target
    assert result["accessStatus"] == "blocked" and result["evidenceUrl"] == first
    assert resolver.destination({"applicationResolution": result}, "old") == target
    assert calls == [first, target]


def test_company_listing_finds_only_matching_job_and_alias_is_supported():
    home = "https://employer.example.com/"
    target = "https://employer.example.com/jobs/123"
    read, _calls = reader(
        {
            home: f'<h1>Example</h1><a href="{target}">신입 업무지원직 병동 직원 채용</a><a href="/jobs/124">신입 업무지원직 미화 직원 채용</a>',
            target: "<h1>Example 병동 직원 채용</h1>",
        }
    )
    result = resolver.resolve(home, "Example", title="Example 신입 업무지원직 병동 직원 채용 공고", read=read)
    assert result["targetUrl"] == target and result["status"] == "resolved"
    read, _ = reader({target: "<h1>Official English Employer 채용</h1>"})
    assert (
        resolver.resolve(target, "공식한글기업", aliases=["Official English Employer"], read=read)["status"]
        == "resolved"
    )


def test_matching_alternative_source_resolves_existing_row_not_other_job(tmp_path):
    con = sqlite3.connect(tmp_path / "jobs.db")
    con.executescript(db.SCHEMA)
    primary = "https://job.alio.go.kr/recruitview.do?idx=1"
    alternative = "https://employer.example.com/jobs/ward"
    wrong = "https://employer.example.com/jobs/cleaning"
    db.upsert(con, "alio_web", "1", "Company 신입 업무지원직 병동 직원 채용", "Company", primary)
    db.upsert(con, "work24", "2", "Company 신입 업무지원직 병동 직원 채용", "Company", alternative)
    db.upsert(con, "work24", "3", "Company 신입 업무지원직 미화 직원 채용", "Company", wrong)
    con.commit()
    rid = con.execute("SELECT id FROM postings WHERE source='alio_web'").fetchone()[0]
    read, calls = reader({primary: PermissionError(), alternative: "<h1>Company 병동 채용</h1>"})
    assert resolver.collect(con, ids=[rid], read=read, clock=lambda: 100)["resolved"] == 1
    data = json.loads(con.execute("SELECT raw FROM postings WHERE id=?", (rid,)).fetchone()[0])["applicationResolution"]
    assert data["targetUrl"] == alternative and data["alternativeSourceUrl"] == alternative
    assert wrong not in calls
    con.close()


def test_unresolved_results_are_scheduled_for_followup_not_daily_final_state(tmp_path):
    con = sqlite3.connect(tmp_path / "jobs.db")
    con.executescript(db.SCHEMA)
    url = "https://demoday.co.kr/recruits/1"
    db.upsert(con, "demoday", "1", "Hiring", "Company", url)
    con.commit()
    read, _ = reader({url: "<h1>Company</h1>"})
    resolver.collect(con, read=read, clock=lambda: 100)
    first = json.loads(con.execute("SELECT raw FROM postings").fetchone()[0])["applicationResolution"]
    assert first["nextCheckAt"] == 160 and first["attempts"] == 1
    resolver.collect(con, read=read, clock=lambda: 161)
    second = json.loads(con.execute("SELECT raw FROM postings").fetchone()[0])["applicationResolution"]
    assert second["nextCheckAt"] == 461 and second["attempts"] == 2
    con.close()


def test_previously_closed_job_does_not_reopen_on_blocked_refresh(tmp_path):
    con = sqlite3.connect(tmp_path / "jobs.db")
    con.executescript(db.SCHEMA)
    url = "https://employer.example.com/jobs/1"
    db.upsert(
        con,
        "recruiter",
        "1",
        "Hiring",
        "Company",
        url,
        raw={"applicationResolution": {"version": 1, "status": "closed", "checkedAt": 0, "targetUrl": url}},
    )
    con.commit()
    read, _ = reader({url: PermissionError()})
    resolver.collect(con, read=read, clock=lambda: 100)
    result = resolver.stored(json.loads(con.execute("SELECT raw FROM postings").fetchone()[0]))
    assert result["status"] == "closed" and result["version"] == resolver.VERSION
    con.close()


def test_collector_proof_requires_exact_original_job_url():
    good = "https://careers.kakao.com/jobs/S-4699"
    proof = resolver.reusable_proof("public_resolution", "group:kakao-S-4699-1", "카카오헬스케어", good)
    assert proof["targetUrl"] == good and proof["evidenceType"] == "collector_contract"
    assert (
        resolver.reusable_proof(
            "public_resolution", "group:kakao-S-4699-1", "카카오헬스케어", "https://careers.kakao.com/jobs/S-4689"
        )
        is None
    )
    assert resolver.reusable_proof("unknown", "1", "Company", good) is None


def test_company_brand_word_does_not_prevent_same_job_match():
    one = resolver.title_terms("2027년 동계 IBK기업은행 체험형 청년인턴 채용공고", "중소기업은행")
    other = resolver.title_terms("2027년 동계 체험형 청년인턴 채용 공채", "중소기업은행")
    assert one == other


def test_due_followup_is_not_starved_by_new_rows(tmp_path):
    con = sqlite3.connect(tmp_path / "jobs.db")
    con.executescript(db.SCHEMA)
    url = "https://demoday.co.kr/recruits/1"
    db.upsert(
        con,
        "demoday",
        "1",
        "Hiring",
        "Company",
        url,
        raw={
            "applicationResolution": {
                "version": resolver.VERSION,
                "status": "review",
                "checkedAt": 100,
                "nextCheckAt": 160,
                "attempts": 1,
            }
        },
    )
    for sid in range(2, 12):
        db.upsert(con, "demoday", str(sid), "Hiring", "Company", "https://demoday.co.kr/recruits/" + str(sid))
    con.commit()
    read, calls = reader({url: "<h1>Company</h1>"})
    resolver.collect(con, limit=1, clock=lambda: 161, read=read)
    assert calls == [url]
    con.close()


def test_missing_employer_does_not_accept_arbitrary_page():
    def read(url):
        raise AssertionError("회사명 없이 원문을 승인하면 안 됨")

    assert resolver.resolve("https://employer.example.com/jobs/1", None, aliases=["Wrong alias"], read=read)["status"] == "review"
    assert (
        resolver.reusable_proof(
            "public_resolution", "group:kakao-S-4699-1", None, "https://careers.kakao.com/jobs/S-4699"
        )
        is None
    )


def test_legacy_work24_http_provider_link_is_upgraded_to_https():
    body='<a onclick="f_goMove(\'http://www.saramin.co.kr/zf_user/recruit/recruit-view?idx=123\');">채용정보 제공 사이트 바로가기</a>'.encode()
    assert resolver.candidates(body,'https://www.work24.go.kr/wk/detail')==['https://www.saramin.co.kr/zf_user/recruit/recruit-view?idx=123']
    private='<a href="http://127.0.0.1/private">지원하기</a>'.encode()
    assert resolver.candidates(private,'https://www.work24.go.kr/wk/detail')==[]
