"""원문 기업명 대조·고용형태 보완과 공개 미리보기의 경계."""
import json
import threading
import time

import pytest

from app import public_preview
from collector import company_logos as logos
from collector import posting_metadata


def test_official_alio_fields_exclude_unrelated_contract_words():
    body = '<h2>예시기관</h2><table><tr><th>고용형태</th><td>정규직</td><th>채용구분</th><td>신입+경력</td></tr><tr><th>우대조건</th><td>기간제 근무 경력 우대</td></tr></table>'
    assert posting_metadata.alio_fields(body, '예시기관') == {'hireTypeNmLst': '정규직', 'recrutSeNm': '신입+경력'}
    with pytest.raises(ValueError, match='기관명 불일치'):
        posting_metadata.alio_fields(body, '다른기관')


def test_structured_employer_identity_is_required():
    data = {'@type': 'JobPosting', 'hiringOrganization': {'name': '예시기업'}, 'employmentType': 'FULL_TIME'}
    body = '<script type="application/ld+json">' + json.dumps(data) + '</script>'
    assert posting_metadata.demoday_fields(body, '예시기업')['employmentType'] == 'FULL_TIME'
    with pytest.raises(ValueError):
        posting_metadata.demoday_fields(body, '다른기업')
    with pytest.raises(ValueError):
        posting_metadata.read('unknown', '1', '예시기업')
    with pytest.raises(ValueError):
        posting_metadata.read('demoday', '../1', '예시기업')


def test_rendering_reuses_validated_robots_without_ignoring_disallow_or_expiry(monkeypatch):
    from collector import application_resolver
    origin = 'https://jobs.example.com'
    monkeypatch.setattr(application_resolver, '_ROBOTS', {origin:(time.time(), {'*':[(False,'/private')]})})
    calls = []
    monkeypatch.setattr(posting_metadata.net, 'allowed', lambda url:calls.append(url) or True)
    assert posting_metadata.source_allowed(origin+'/public')
    assert not posting_metadata.source_allowed(origin+'/private')
    assert calls == []
    application_resolver._ROBOTS[origin] = (0, {'*':[(False,'/')]})
    assert posting_metadata.source_allowed(origin+'/public')
    assert calls == [origin+'/public']


def test_preview_enriches_visible_id_without_changing_original_content(tmp_path, monkeypatch):
    done = threading.Event()
    calls = []
    def reader(source, sid, name):
        calls.append((source, sid, name))
        return {'@type': 'JobPosting', 'hiringOrganization': {'name': name}, 'employmentType': 'FULL_TIME'}
    monkeypatch.setattr(logos, 'run', lambda *a, **kw: done.set())
    preview = public_preview.Preview('https://example.com', tmp_path / 'jobs.db', reader=reader)
    item = {'id': 'demoday-1', 'companyName': '예시기업', 'title': '개발자 채용', 'employmentTypes': [], 'positions': [{'id': 'demoday-1-1', 'name': '개발자 채용', 'employmentTypes': [], 'employmentType': '신입', 'content': '<p>기존 상세 원문</p>'}]}
    try:
        preview.remember(item)
        preview.metadata(['demoday-1'])
        assert done.wait(2)
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline and '정규직' not in preview.overlay(item)['employmentTypes']:
            threading.Event().wait(0.01)
        result = preview.overlay(item)
        assert result['employmentTypes'] == ['정규직']
        assert result['positions'][0]['content'] == '<p>기존 상세 원문</p>'
        assert result['positions'][0]['employmentType'] == '정규직'
        preview.metadata(['demoday-1', 'not-known'])
        assert calls == [('demoday', '1', '예시기업')]
        assert item['employmentTypes'] == []
        assert not public_preview.SAFE_ROUTE.fullmatch('/api/v1/auth/me')
        assert public_preview.SAFE_ROUTE.fullmatch('/api/v1/companies')
    finally:
        preview.close()


@pytest.mark.parametrize('url', ['http://example.com','https://name:secret@example.com','https://example.com/private','https://example.com?token=x'])
def test_preview_only_accepts_explicit_public_api_origin(tmp_path, url):
    with pytest.raises(ValueError):
        public_preview.Preview(url, tmp_path / 'jobs.db')


def test_alio_web_saves_employment_column(tmp_path, monkeypatch):
    from app.job_postings import employment_types
    from collector import db
    from collector.sources import alio
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "source.db")
    row = '<input name="idxs" value="1"><a href="/recruitview.do?idx=1">직원 채용</a></td><td>예시기관</td><td>서울</td><td>정규직</td><td>2026.10.28</td><td>26.11.10</br>'
    class Response:
        text = row
    monkeypatch.setattr(alio.net, "get", lambda *a, **kw: Response())
    monkeypatch.setattr(alio.net, "post", lambda *a, **kw: Response())
    con = db.connect()
    try:
        assert alio.run_web(con, max_pages=1) == (1, 1)
        raw = json.loads(con.execute("SELECT raw FROM postings").fetchone()[0])
        assert raw == {"hireTypeNmLst": "정규직"}
        assert employment_types("alio_web", json.dumps(raw), "직원 채용", raw) == ["정규직"]
    finally:
        con.close()


def test_rallit_requires_matching_company_and_posting_id():
    item = {"id":4443,"companyName":"WE17 (위17)","companyLogo":"https://cdn.example.com/logo.png"}
    assert posting_metadata.rallit_fields(item,"4443","WE17 (위17)")["companyLogo"].endswith("logo.png")
    for sid,name in [("4444","WE17 (위17)"),("4443","다른기업")]:
        with pytest.raises(ValueError):
            posting_metadata.rallit_fields(item,sid,name)


def test_preview_rejects_encoded_paths_outside_public_routes():
    assert public_preview.public_route("/api/v1/job-postings/group%3Asamsung-1")
    assert public_preview.public_route("/api/v1/posting-formats/351")
    for path in ("/api/v1/posting-formats", "/api/v1/posting-formats/351/delete", "/api/v1/posting-formats/%2e%2e", "/api/v1/posting-formats/abc"):
        assert not public_preview.public_route(path)
    for path in ("/api/v1/auth/me", "/api/v1/job-postings/%2e%2e%2fauth", "/api/v1/job-postings/%252e%252e"):
        assert not public_preview.public_route(path)


def test_current_page_is_prioritized_over_previous_page_backlog(tmp_path, monkeypatch):
    started, release, done = threading.Event(), threading.Event(), threading.Event()
    calls = []
    def reader(source, sid, name):
        calls.append(sid)
        if sid == '0':
            started.set()
            assert release.wait(2)
        if sid == '2':
            done.set()
        return {'@type':'JobPosting','hiringOrganization':{'name':name},'employmentType':'FULL_TIME'}
    monkeypatch.setattr(logos, 'run', lambda *a, **kw: None)
    preview = public_preview.Preview('https://example.com', tmp_path / 'jobs.db', reader=reader)
    def item(sid):
        return {'id':f'demoday-{sid}','companyName':f'기업{sid}','title':'채용','employmentTypes':[], 'positions':[{'id':f'demoday-{sid}-1','name':'채용','employmentTypes':[],'employmentType':''}]}
    try:
        preview.request(item('0'))
        assert started.wait(2)
        preview.request(item('2'))
        preview.request(item('3'))
        release.set()
        assert done.wait(2)
        assert calls[:3] == ['0','3','2']
    finally:
        release.set()
        preview.close()


def test_metadata_api_limits_ids_and_does_not_return_posting_body(tmp_path, monkeypatch):
    import sqlite3

    from fastapi.testclient import TestClient

    from app import main
    monkeypatch.setattr(main, '_connect', lambda: sqlite3.connect(tmp_path / 'meta.db'))
    posting = {'id':'demoday-1','companyName':'예시기업','employmentTypes':['정규직'],'positions':[{'id':'demoday-1-1','employmentType':'정규직','employmentTypes':['정규직'],'content':'원문 전체'}]}
    monkeypatch.setattr(main, '_cache_entry', lambda con: {'items':[posting]})
    client = TestClient(main.app)
    response = client.get('/api/v1/job-posting-metadata',params={'ids':'demoday-1,unknown'})
    assert response.status_code == 200
    assert len(response.json()['items']) == 1
    assert 'content' not in response.json()['items'][0]['positions'][0]
    assert client.get('/api/v1/job-posting-metadata',params={'ids':','.join(f'item{i}' for i in range(25))}).status_code == 400
    assert client.get('/api/v1/job-posting-metadata',params={'ids':'a'*3601}).status_code == 422


def test_preview_reopens_existing_cache_and_updates_employment(tmp_path, monkeypatch):
    done = threading.Event()
    monkeypatch.setattr(logos, 'run', lambda *a, **kw: done.set())
    item = {'id':'demoday-1','companyName':'예시기업','title':'채용','employmentTypes':[], 'positions':[{'id':'demoday-1-1','name':'채용','employmentTypes':[],'employmentType':''}]}
    for code, label in [('FULL_TIME','정규직'),('CONTRACTOR','계약직')]:
        done.clear()
        preview = public_preview.Preview('https://example.com', tmp_path / 'jobs.db', reader=lambda *args, value=code: {'@type':'JobPosting','hiringOrganization':{'name':'예시기업'},'employmentType':value})
        try:
            preview.request(item)
            assert done.wait(2)
            deadline = time.monotonic() + 2
            while time.monotonic() < deadline and label not in preview.overlay(item)['employmentTypes']:
                threading.Event().wait(0.01)
            assert preview.overlay(item)['employmentTypes'] == [label]
        finally:
            preview.close()


def test_public_get_retries_interrupted_body_once(monkeypatch):
    import httpx
    calls = []
    def respond(request):
        calls.append(request)
        if len(calls) == 1:
            raise httpx.RemoteProtocolError('incomplete body')
        return httpx.Response(200, json={'items':[]})
    original = httpx.Client
    monkeypatch.setattr(public_preview.httpx, 'Client', lambda **kw: original(transport=httpx.MockTransport(respond), **kw))
    status, _, body = public_preview.public_get('https://example.com/api/v1/job-postings')
    assert status == 200 and json.loads(body) == {'items':[]}
    assert len(calls) == 2
    assert calls[0].headers['accept-encoding'] == 'gzip'
    assert calls[0].headers['connection'] == 'close'


def test_merged_posting_can_use_verified_representative_source(tmp_path, monkeypatch):
    done = threading.Event()
    calls = []
    monkeypatch.setattr(logos, 'run', lambda *a, **kw: done.set())
    def reader(source, sid, company):
        calls.append((source,sid))
        return {'@type':'JobPosting','hiringOrganization':{'name':company},'employmentType':'FULL_TIME'}
    preview = public_preview.Preview('https://example.com', tmp_path / 'jobs.db', reader=reader)
    item = {'id':'demoday-1','companyName':'예시기업','title':'채용','employmentTypes':[], 'positions':[{'id':'work24-394873-1','name':'채용','employmentTypes':[],'employmentType':''}]}
    try:
        preview.request(item)
        assert done.wait(2)
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline and '정규직' not in preview.overlay(item)['employmentTypes']:
            threading.Event().wait(0.01)
        result = preview.overlay(item)
        unknown = {'id':'demoday-999','companyName':'다른기업','title':'채용','employmentTypes':[], 'positions':[]}
        assert preview.overlay_many([item, unknown]) == [result, preview.overlay(unknown)]
        assert calls == [('demoday','1')]
        assert result['employmentTypes'] == ['정규직']
        assert result['positions'][0]['id'] == 'work24-394873-1'
    finally:
        preview.close()


def test_public_get_retries_temporary_server_error_once(monkeypatch):
    import httpx
    calls=[]
    def respond(request):
        calls.append(request)
        return httpx.Response(503 if len(calls)==1 else 200,json={'items':[]})
    original=httpx.Client
    monkeypatch.setattr(public_preview.httpx,'Client',lambda **kwargs:original(transport=httpx.MockTransport(respond),**kwargs))
    assert public_preview.public_get('https://example.com/api/v1/job-postings')[0]==200
    assert len(calls)==2


def test_demoday_original_apply_link_is_exact_and_unambiguous():
    data={'@type':'JobPosting','hiringOrganization':{'name':'Company'}}
    body='<script type="application/ld+json">'+json.dumps(data)+'</script>'
    result=posting_metadata.demoday_fields(body+'<a href="https://www.wanted.co.kr/wd/394832?client_id=tracking">원티드에서 지원하기</a>','Company')
    assert result['originalApplyUrl']=='https://www.wanted.co.kr/wd/394832'
    assert posting_metadata.original_apply_url('demoday',result).endswith('/394832')
    for link in ['https://www.wanted.co.kr.evil.test/wd/1','http://www.wanted.co.kr/wd/1','https://www.wanted.co.kr/wd/1#fragment']:
        assert 'originalApplyUrl' not in posting_metadata.demoday_fields(body+f'<a href="{link}">지원하기</a>','Company')
    ambiguous=body+'<a href="https://www.wanted.co.kr/wd/1">지원</a><a href="https://www.wanted.co.kr/wd/2">지원</a>'
    assert 'originalApplyUrl' not in posting_metadata.demoday_fields(ambiguous,'Company')
    assert posting_metadata.original_apply_url('work24',result) is None


def test_preview_source_failure_still_attempts_logo_collection(tmp_path, monkeypatch):
    done = threading.Event()
    calls = []
    def unavailable(*args):
        raise ValueError("source unavailable")
    def collect(con, **kwargs):
        calls.append(kwargs["names"])
        assert con.execute("SELECT name FROM companies WHERE source='public_posting'").fetchone()[0] == "새기업"
        done.set()
    monkeypatch.setattr(logos, "run", collect)
    preview = public_preview.Preview('https://example.com', tmp_path / 'jobs.db', reader=unavailable)
    item = {'id':'demoday-1','companyName':'새기업','title':'채용','positions':[{'id':'demoday-1-1','name':'채용'}]}
    try:
        preview.remember(item)
        preview.metadata([item['id']])
        assert done.wait(2)
        assert calls == [["새기업"]]
    finally:
        preview.close()


def test_preview_registers_unvisited_companies_for_independent_worker(tmp_path, monkeypatch):
    workers = []
    class Worker:
        def __init__(self, **kwargs):
            self.names = []
            self.closed = False
            workers.append(self)
        def request(self, names):
            self.names.extend(names)
        def close(self):
            self.closed = True
    monkeypatch.setattr(logos, "LogoWorker", Worker)
    monkeypatch.setattr(public_preview.application_resolver, "ResolverWorker", Worker)
    preview = public_preview.Preview('https://example.com', tmp_path / 'jobs.db')
    item = {'id':'unknown-1','companyName':'미방문기업','title':'채용','positions':[{'id':'unknown-1','name':'채용'}]}
    try:
        preview.remember({'items':[item]})
        with preview.connect() as con:
            assert con.execute("SELECT name FROM companies WHERE source='public_posting'").fetchall() == [('미방문기업',)]
        preview.remember({'items':[item]})
        assert len(preview.known_companies) == 1
        assert preview.logo_worker is not None
    finally:
        preview.close()
    assert all(worker.closed for worker in workers)


def test_branding_follows_work24_to_exact_original_employer():
    source='https://www.work24.go.kr/wk/detail?id=1'
    original='https://job.career.co.kr/recruit/view/1'
    calls=[]
    def read(url):
        calls.append(url)
        if url==source:
            return ('<h1>예시기업 채용</h1><a href="'+original+'">지원하기</a>').encode(),url
        payload={'@type':'JobPosting','hiringOrganization':{'name':'주식회사 예시기업','logo':{'url':'http://cdn.example.com/기업 로고.png'},'sameAs':'www.employer.example.com'}}
        return ('<script type="application/ld+json">'+json.dumps(payload)+'</script>').encode(),url
    result=posting_metadata.branding(source,'예시기업',read=read)
    assert calls==[source,original]
    assert result['name']=='예시기업'
    assert result['logo']=='https://cdn.example.com/기업 로고.png'
    assert result['url']=='https://www.employer.example.com'
    assert result['evidenceUrl']==original


def test_branding_excludes_other_employer_and_platform_header():
    payload={'@type':'JobPosting','hiringOrganization':{'name':'다른기업','logo':'https://cdn.example.com/other.png'}}
    body=('<img class="logo" src="https://example.com/platform.png"><script type="application/ld+json">'+json.dumps(payload)+'</script>').encode()
    with pytest.raises(ValueError,match='원본 로고 없음'):
        posting_metadata.branding('https://jobs.example.com/1','예시기업',read=lambda url:(body,url))


def test_rndjob_logo_requires_same_company_box():
    body=b'<div class="r_box"><div class="logo_box"><img src="/upload_file/emp/logo/a.png"></div><div class="company_box"><p class="name">Company A</p></div></div>'
    result=posting_metadata.branding('https://www.rndjob.or.kr/info/eview01.asp?gno=1','Company A',read=lambda url:(body,url))
    assert result['logo']=='https://www.rndjob.or.kr/upload_file/emp/logo/a.png'
    with pytest.raises(ValueError):
        posting_metadata.branding('https://www.rndjob.or.kr/info/eview01.asp?gno=1','Company B',read=lambda url:(body,url))


def test_preview_registers_posting_without_visit_and_keeps_employment(tmp_path, monkeypatch):
    monkeypatch.setattr(logos,'run',lambda *args,**kwargs:None)
    preview=public_preview.Preview('https://example.com',tmp_path/'jobs.db',reader=lambda *args:{})
    item={'id':'work24-123','companyName':'새기업','title':'개발자','applyUrl':'https://jobs.example.com/1','employmentTypes':['계약직'],'positions':[{'id':'work24-123-1','name':'개발자','applyUrl':'https://jobs.example.com/1','employmentTypes':['계약직'],'employmentType':'계약직'}]}
    try:
        preview.remember({'items':[item]})
        with preview.connect() as con:
            assert con.execute("SELECT source,source_id FROM postings").fetchall()==[('work24','123')]
            con.execute('UPDATE postings SET raw=?',(json.dumps({'employerBranding':{'name':'새기업','logo':'https://cdn.example.com/logo.png'}}),))
            con.commit()
        assert preview.overlay_many([item])[0]['employmentTypes']==['계약직']
    finally:preview.close()


def test_greeting_logo_is_bound_to_exact_tenant_owner():
    data={'props':{'pageProps':{'careerBootInfo':{'design':{'header':{'logoUrl':'https://opening-attachments.greetinghr.com/company/logo.png'},'footer':{'companyName':'인공지능·소프트웨어협회'}}}}}}
    body=('<script id="__NEXT_DATA__" type="application/json">'+json.dumps(data)+'</script>').encode()
    read=lambda url:(body,url)
    result=posting_metadata.branding('https://tenant.career.greetinghr.com/o/1','인공지능소프트웨어협회',read=read)
    assert result['logo'].endswith('/company/logo.png')
    with pytest.raises(ValueError):
        posting_metadata.branding('https://tenant.career.greetinghr.com/o/1','다른기업',read=read)
    with pytest.raises(ValueError):
        posting_metadata.branding('https://unrelated.example.com/o/1','인공지능소프트웨어협회',read=read)


def test_saramin_homepage_requires_exact_current_employer_not_recommendations():
    body='<meta name="description" content="(주)데이터씨, 물류 담당자 채용, 홈페이지:https://cacheby.example.com"><script>{"company_nm":"다른기업","logo_src":"other.png"}</script>'.encode()
    read=lambda url:(body,url)
    result=posting_metadata.branding('https://www.saramin.co.kr/zf_user/recruit/recruit-view?idx=1','데이터씨',read=read)
    assert result=={'name':'데이터씨','url':'https://cacheby.example.com','evidenceUrl':'https://www.saramin.co.kr/zf_user/recruit/recruit-view?idx=1'}
    with pytest.raises(ValueError):posting_metadata.branding('https://www.saramin.co.kr/zf_user/recruit/recruit-view?idx=1','다른기업',read=read)


def test_group_homepage_render_failure_becomes_retryable_collection_error(monkeypatch):
    from playwright.sync_api import Error as BrowserError
    def fail(*args):raise BrowserError('temporary browser navigation failure')
    monkeypatch.setattr(posting_metadata,'_rendered_employer_homepage',fail)
    with pytest.raises(ValueError,match='공개 기업 소개 화면 조회 실패'):
        posting_metadata.rendered_employer_homepage('https://tenant.recruiter.co.kr/career/jobs/1','Company')


def test_saramin_company_logo_is_bound_to_exact_employer_profile():
    body = '''<div class="wrap_info"><h3><a href="/zf_user/company-info/view?csn=OWNER">예시기업</a></h3>
    <div class="logo"><a href="/zf_user/company-info/view?csn=OWNER"><img alt="예시기업" src="https://clogo.saramin.co.kr/company/logo/owner.png"></a></div>
    <dl><dt>홈페이지</dt><dd><a href="https://employer.example.com">기업</a></dd></dl></div>
    <a href="/zf_user/company-info/view?csn=OTHER"><img alt="예시기업" src="https://clogo.saramin.co.kr/company/logo/wrong.png"></a>'''
    url = 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1'
    result = posting_metadata.saramin_organization(body, '예시기업', url)
    assert result['logo'] == 'https://clogo.saramin.co.kr/company/logo/owner.png'
    assert result['url'] == 'https://employer.example.com'
    assert logos.origin(result['logo'], asset=True) == 'https://clogo.saramin.co.kr'
    with pytest.raises(ValueError):
        posting_metadata.saramin_organization(body, '다른기업', url)
    with pytest.raises(ValueError):
        logos.origin('https://clogo.saramin.co.kr/platform-logo.png', asset=True)


def test_saramin_unregistered_logo_is_not_replaced_with_platform_logo():
    body = '<a href="/zf_user/company-info/view?csn=OWNER">예시기업</a><img alt="예시기업" src="https://www.saraminimage.co.kr/logo.png">'
    with pytest.raises(ValueError):
        posting_metadata.saramin_organization(body, '예시기업', 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1')


def test_work24_saramin_fast_path_uses_observed_original_id_and_verifies_employer(monkeypatch):
    body = '''<div class="jv_header" data-rec_idx="123"></div><div class="wrap_info">
    <a href="/zf_user/company-info/view?csn=OWNER">예시기업</a>
    <a href="/zf_user/company-info/view?csn=OWNER"><img alt="예시기업" src="https://clogo.saramin.co.kr/company/logo/owner.png"></a></div>'''
    calls = []
    def fragment(sid):
        calls.append(sid)
        return body
    monkeypatch.setattr(posting_metadata, '_read_saramin_fragment', fragment)
    result = posting_metadata.branding('https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=123&infoTypeCd=CSI', '예시기업')
    assert result['logo'].endswith('/company/logo/owner.png')
    assert result['evidenceUrl'].endswith('?rec_idx=123')
    assert calls == ['123']
    with pytest.raises(ValueError, match='공고 번호 불일치'):
        posting_metadata.saramin_fragment('456', '예시기업')
    with pytest.raises(ValueError, match='프로필 불일치'):
        posting_metadata.saramin_fragment('123', '다른기업')


@pytest.mark.parametrize('url', [
    'https://example.com/?wantedAuthNo=123&infoTypeCd=CSI',
    'https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=123&infoTypeCd=CJK',
    'https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=123&wantedAuthNo=456&infoTypeCd=CSI',
    'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=abc',
])
def test_saramin_fast_path_rejects_unrelated_host_provider_or_ambiguous_id(url):
    assert posting_metadata.saramin_source_id(url) is None


def test_work24_native_logo_matches_job_and_employer_not_platform():
    body = '''<script>const WANTED_AUTH_NO = "K123";const WANTED_CUST_NO = "99";</script>
    <div class="emp_colbox_div"><ul class="corp_info_grp"><li><em class="tit">기업명</em>예시기관</li></ul>
    <img class="corp_logo" alt="예시기관 로고" src="https://www.work.go.kr/framework/filedownload/getImage.do?filePathName=public-image">
    <a href="https://employer.example.com">홈페이지</a></div>
    <img alt="고용24 로고" src="/cm/static/images/logo.svg">'''
    url = 'https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K123&infoTypeCd=VALIDATION'
    result = posting_metadata.branding(url, '예시기관', read=lambda target:(body,target))
    assert result['logo'].endswith('filePathName=public-image')
    assert result['sourceCompanyId'] == 'work24:99'
    assert result['url'] == 'https://employer.example.com'
    with pytest.raises(ValueError):
        posting_metadata.work24_organization(body, '다른기관', url)
    with pytest.raises(ValueError):
        posting_metadata.work24_organization(body, '예시기관', url.replace('K123','K456'))


def test_wanted_current_job_company_logo_excludes_banner_and_other_job():
    data = {'props': {'pageProps': {'initialData': {'id': 123, 'company': {
        'company_name': '예시기업', 'logo_image': 'https://static.wanted.co.kr/images/wdes/logo.png',
        'title_images': ['https://static.wanted.co.kr/images/company/banner.jpg']}}}}}
    body = '<script id="__NEXT_DATA__" type="application/json">' + json.dumps(data) + '</script>'
    read = lambda url: (body, url)
    result = posting_metadata.branding('https://www.wanted.co.kr/wd/123', '예시기업', read=read)
    assert result['logo'].endswith('/images/wdes/logo.png')
    with pytest.raises(ValueError):
        posting_metadata.branding('https://www.wanted.co.kr/wd/456', '예시기업', read=read)
    with pytest.raises(ValueError):
        posting_metadata.branding('https://www.wanted.co.kr/wd/123', '다른기업', read=read)


@pytest.mark.parametrize('query_job,profile_name,success', [('123','예시기업',True), ('456','예시기업',False), ('123','다른기업',False)])
def test_jobkorea_logo_requires_current_job_and_matching_profile(query_job, profile_name, success):
    state = {'mutations': [], 'queries': [{'queryKey': ['CORP_INFO', query_job], 'state': {'data': {
        'base': {'name': '예시기업'}, 'top1000Companies': {'id': 7, 'uniqueCompanyNo': '99'}}}}]}
    flight = '18:["$","component",null,{"state":' + json.dumps(state, separators=(',',':')) + '} ]'
    body = '<script>self.__next_f.push(' + json.dumps([1, flight]) + ')</script>'
    profile = '<div class="company-header-branding-body"><div class="name">' + profile_name + '</div></div><img alt="예시기업 로고" src="https://imgs.jobkorea.co.kr/img1/Co_Logo/Logo/owner.png?v=123&amp;hash=r"><img alt="JOBKOREA" src="https://file2.jobkorea.co.kr/promotion.png">'
    calls = []
    def read(url):
        calls.append(url)
        assert url == 'https://www.jobkorea.co.kr/company/99/?C_IDX=7'
        return profile, url
    url = 'https://www.jobkorea.co.kr/Recruit/GI_Read/123'
    if success:
        result = posting_metadata.jobkorea_organization(body, '예시기업', url, read)
        assert result['logo'] == 'https://imgs.jobkorea.co.kr/img1/Co_Logo/Logo/owner.png?hash=r'
        assert logos.origin(result['logo'], asset=True) == 'https://imgs.jobkorea.co.kr'
    else:
        with pytest.raises(ValueError):
            posting_metadata.jobkorea_organization(body, '예시기업', url, read)
        if query_job != '123':
            assert calls == []


def test_public_listing_cache_preserves_items_and_gzip(tmp_path):
    import gzip
    calls=[]
    preview=public_preview.Preview('https://example.com',tmp_path/'jobs.db',reader=lambda *args:{})
    def reader(url):
        calls.append(url)
        return 200,'application/json',json.dumps({'items':[{'id':'one','companyName':'기업','positions':[]}],'total':1}).encode()
    try:
        first=preview.list_response(reader=reader,clock=lambda:0)
        second=preview.list_response(reader=reader,clock=lambda:1)
        assert first==second
        assert len(calls)==1
        assert gzip.decompress(first[3])==first[2]
        assert json.loads(first[2])['items'][0]['id']=='one'
    finally:preview.close()


def test_public_listing_revalidates_without_blocking_and_does_not_keep_failed_cache_forever(tmp_path):
    entered=threading.Event()
    release=threading.Event()
    preview=public_preview.Preview('https://example.com',tmp_path/'jobs.db',reader=lambda *args:{})
    def first(url):return 200,'application/json',json.dumps({'items':[],'total':0}).encode()
    def delayed(url):
        entered.set()
        assert release.wait(2)
        return 200,'application/json',json.dumps({'items':[],'total':2}).encode()
    def failed(url):raise OSError('temporary upstream failure')
    try:
        original=preview.list_response(reader=first,clock=lambda:0)
        stale=preview.list_response(reader=delayed,clock=lambda:31)
        assert stale==original
        assert entered.wait(2)
        release.set()
        with preview.list_condition:
            assert preview.list_condition.wait_for(lambda:not preview.list_refreshing,timeout=2)
        assert json.loads(preview.list_response(reader=failed,clock=lambda:32)[2])['total']==2
        with pytest.raises(OSError):preview.list_response(reader=failed,clock=lambda:332)
    finally:
        release.set()
        preview.close()


def test_public_listing_simultaneous_cold_requests_share_one_upstream_request(tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    entered=threading.Event();release=threading.Event();calls=[]
    preview=public_preview.Preview('https://example.com',tmp_path/'jobs.db',reader=lambda *args:{})
    def reader(url):
        calls.append(url);entered.set();assert release.wait(2)
        return 200,'application/json',b'{"items":[],"total":0}'
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            first=pool.submit(preview.list_response,reader=reader,clock=lambda:0)
            assert entered.wait(2)
            second=pool.submit(preview.list_response,reader=reader,clock=lambda:0)
            release.set()
            assert first.result(timeout=2)==second.result(timeout=2)
        assert len(calls)==1
    finally:
        release.set();preview.close()


def test_public_get_decodes_gzip_before_json_delivery(monkeypatch):
    import gzip

    import httpx
    data=b'{"items":[],"total":0}'
    def respond(request):
        assert request.headers['accept-encoding']=='gzip'
        return httpx.Response(200,headers={'Content-Encoding':'gzip','Content-Type':'application/json'},content=gzip.compress(data))
    original=httpx.Client
    monkeypatch.setattr(public_preview.httpx,'Client',lambda **kwargs:original(transport=httpx.MockTransport(respond),**kwargs))
    assert public_preview.public_get('https://example.com/api/v1/job-postings')[2]==data


@pytest.mark.parametrize("invalid", [None, "name", "id", "error", "redirect"])
def test_kosmes_homepage_requires_matching_public_company(invalid):
    url = 'https://job.kosmes.or.kr/cmmn/jopblanc/view.do?jopblancIdx=123'
    body = "<script>getEnpinfo('1234567890', function() {});</script>"
    company = {'bzno': '1234567890', 'enp_nm': '예시기업', 'hpage_url': 'www.example.com'}
    header = {'bzno': '1234567890', 'errcd': '00'}
    if invalid == 'name': company['enp_nm'] = '다른기업'
    if invalid == 'id': company['bzno'] = '0000000000'
    if invalid == 'error': header['errcd'] = '01'
    def reader(target):
        if target == url: return body, url
        assert target == 'https://job.kosmes.or.kr/cmmn/kedex/getEnpinfo.do?bzno=1234567890'
        return json.dumps({'enpinfo': {'KED': {'HEADER': header, 'CONTENTS': {'ENPintr0000': company}}}}), ('https://other.example.com/' if invalid == 'redirect' else target)
    if invalid:
        with pytest.raises(ValueError): posting_metadata.branding(url, '예시기업', read=reader)
    else:
        result = posting_metadata.branding(url, '예시기업', read=reader)
        assert result == {'name': '예시기업', 'url': 'https://www.example.com', 'evidenceUrl': url, 'sourceCompanyId': 'kosmes:1234567890'}


def test_kosmes_never_uses_ambiguous_business_identifier():
    body = "<script>getEnpinfo('1234567890', f);getEnpinfo('0000000000', f);</script>"
    with pytest.raises(ValueError, match='식별자'):
        posting_metadata.kosmes_organization(body, '예시기업', 'https://job.kosmes.or.kr/jopblanc/view.do', lambda _: pytest.fail('조회하지 않음'))


@pytest.mark.parametrize('job_id,profile_name,success', [('123','예시기업',True), ('456','예시기업',False), ('123','다른기업',False)])
def test_jobkorea_regular_company_logo_uses_current_job_member(job_id, profile_name, success):
    state = {'mutations': [], 'queries': [
        {'queryKey': ['CORP_INFO', '123'], 'state': {'data': {'base': {'name': '예시기업'}, 'top1000Companies': None}}},
        {'queryKey': ['JOBS', job_id], 'state': {'data': {'base': {'memberSystemNo': 4041}}}},
    ]}
    flight = '18:' + json.dumps(state, separators=(',', ':'))
    body = '<script>self.__next_f.push(' + json.dumps([1, flight]) + ')</script>'
    profile = '<div class="company-header-branding-body"><div class="name">' + profile_name + '</div></div><img alt="예시기업" src="https://imgs.jobkorea.co.kr/img1/Co_Logo/Logo/owner.jpg?v=123">'
    calls = []
    def read(url):
        calls.append(url)
        assert url == 'https://www.jobkorea.co.kr/Recruit/Co_Read/C/4041'
        return profile, url
    if success:
        result = posting_metadata.jobkorea_organization(body, '예시기업', 'https://www.jobkorea.co.kr/Recruit/GI_Read/123', read)
        assert result['sourceCompanyId'] == 'jobkorea-member:4041'
        assert result['logo'].endswith('owner.jpg')
    else:
        with pytest.raises(ValueError):
            posting_metadata.jobkorea_organization(body, '예시기업', 'https://www.jobkorea.co.kr/Recruit/GI_Read/123', read)
        if job_id != '123': assert not calls



def test_one_character_legal_company_still_requires_exact_original_name():
    org = {'@type':'JobPosting', 'hiringOrganization':{'name':'숲','logo':'https://cdn.example.com/logo.png'}}
    body = '<script type="application/ld+json">' + json.dumps(org) + '</script>'
    def read(url): return body, url
    assert posting_metadata.branding('https://careers.example.com/jobs/1', '숲', read=read)['name'] == '숲'
    with pytest.raises(ValueError):
        posting_metadata.branding('https://careers.example.com/jobs/1', '꿈', read=read)



@pytest.mark.parametrize('placeholder', ['None', 'null', 'undefined', '-'])
def test_logo_placeholder_is_not_a_real_asset(placeholder):
    org = {'@type': 'JobPosting', 'hiringOrganization': {'name':'예시기업(Example)', 'logo':placeholder}}
    body = '<script type="application/ld+json">' + json.dumps(org) + '</script>'
    with pytest.raises(ValueError):
        posting_metadata.branding('https://careers.example.com/jobs/1','예시기업',read=lambda url:(body,url))


def test_english_translation_is_accepted_but_korean_branch_is_preserved():
    assert posting_metadata.matches('예시기업(Example)', '예시기업')
    assert not posting_metadata.matches('예시기업(부산지점)', '예시기업')



@pytest.mark.parametrize('path,company_id,success', [('/pds/united_company/logo/10004_logo.jpg','owner',True),('/pds/promotion/banner.jpg','owner',False),('/pds/united_company/logo/10004_logo.jpg','other',False)])
def test_saramin_enterprise_logo_keeps_profile_identity_guard(path, company_id, success):
    body = '<a href="/zf_user/company-info/view?csn=owner">예시기업</a><a href="/zf_user/company-info/view?csn=' + company_id + '"><img alt="예시기업" src="https://webpds.saramin.co.kr' + path + '"></a>'
    url = 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1'
    if success:
        result = posting_metadata.saramin_organization(body,'예시기업',url)
        assert result['logo'] == 'https://webpds.saramin.co.kr' + path
        assert logos.origin(result['logo'],asset=True) == 'https://webpds.saramin.co.kr'
    else:
        with pytest.raises(ValueError):posting_metadata.saramin_organization(body,'예시기업',url)



def test_verified_source_without_branding_does_not_repeat_same_page(monkeypatch):
    from collector import application_resolver
    def absent(*args): raise posting_metadata.BrandingUnavailable('미등록')
    monkeypatch.setattr(posting_metadata, 'saramin_fragment', absent)
    monkeypatch.setattr(application_resolver, 'page', lambda url:pytest.fail('같은 출처를 재조회하지 않음'))
    with pytest.raises(posting_metadata.BrandingUnavailable):
        posting_metadata.branding('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1', '예시기업')


def test_wrong_company_is_not_misreported_as_verified_missing_branding():
    body='<a href="/zf_user/company-info/view?csn=owner">다른기업</a>'
    with pytest.raises(ValueError) as error:
        posting_metadata.saramin_organization(body, '예시기업', 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1')
    assert not isinstance(error.value, posting_metadata.BrandingUnavailable)


@pytest.mark.parametrize("path", ["/api/v1/companies", "/api/v1/companies/discover", "/api/v1/companies/1234567890123/insights"])
def test_preview_accepts_public_company_routes(path):
    assert public_preview.public_route(path)


@pytest.mark.parametrize("path", ["/api/v1/companies/private", "/api/v1/companies/123/insights", "/api/v1/companies/1234567890123/delete", "/api/v1/companies/%2e%2e/auth"])
def test_preview_rejects_unknown_company_routes(path):
    assert not public_preview.public_route(path)


def test_company_response_does_not_enter_posting_overlay(monkeypatch):
    import json
    import threading
    import urllib.request
    from http.server import HTTPServer
    from types import SimpleNamespace

    payload = {"items": [{"id": "1234567890123", "name": "시험 기업"}], "totalCount": 1}
    body = json.dumps(payload).encode()
    monkeypatch.setattr(public_preview, "public_get", lambda url: (200, "application/json", body))
    # 공고 전용 메서드가 없는 객체로 기업정보 응답의 완전한 우회를 확인한다.
    server = HTTPServer(("127.0.0.1", 0), public_preview.handler(SimpleNamespace(upstream="https://example.com")))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{server.server_port}/api/v1/companies/discover?page=1") as response:
            assert response.status == 200
            assert json.load(response) == payload
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
