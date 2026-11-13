"""신규 기업 발견·법인 대조·재시도·후속 공고 재사용. 외부 응답은 시험 자료다."""
import io
import json
import sqlite3
import threading

import httpx
import pytest
from PIL import Image

from collector import company_logos as logos
from collector import db
from collector import employer_homepages as homes


@pytest.fixture
def con(tmp_path):
    connection=sqlite3.connect(tmp_path/'jobs.db')
    connection.executescript(db.SCHEMA)
    yield connection
    connection.close()


def mock_provider(monkeypatch, rows, total=None):
    original=httpx.Client
    payload={'response':{'header':{'resultCode':'00'},'body':{'totalCount':len(rows) if total is None else total,'items':{'item':rows}}}}
    monkeypatch.setattr(homes,'load_env',lambda:{'FSC_API_KEY':'test-secret'})
    monkeypatch.setattr(homes.net,'throttle',lambda url:None)
    monkeypatch.setattr(homes.httpx,'Client',lambda **kwargs:original(transport=httpx.MockTransport(lambda req:httpx.Response(200,json=payload)),**kwargs))


def row(name='예시기업',ident='1101110000001',date='20261028',homepage='https://example.com'):
    return {'corpNm':name,'crno':ident,'lastOpegDt':date,'enpHmpgUrl':homepage,'enpRprFnm':'저장하면 안 되는 원본 필드'}


def test_posting_search_labels_share_only_verified_identity(con, monkeypatch):
    monkeypatch.setattr(homes, "registry", lambda: {})
    for name, identity, alias in [
        ("한빛전자", "entity-a", "Hanbit Electronics"),
        ("한빛테크", "entity-a", "Hanbit Tech"),
        ("한빛물산", "entity-b", "Hanbit Trading"),
    ]:
        db.upsert_company(con, "fsc_logo_lookup", identity + ":" + homes.key(name),
                          name, raw={"aliases": [alias]})
    labels = homes.posting_search_labels(con)
    assert "Hanbit Tech" in labels[homes.key("한빛전자")]
    assert "Hanbit Electronics" in labels[homes.key("한빛테크")]
    assert "Hanbit Trading" not in labels[homes.key("한빛전자")]


def test_posting_search_labels_accept_legacy_database(monkeypatch):
    monkeypatch.setattr(homes, "registry", lambda: {})
    with sqlite3.connect(":memory:") as connection:
        assert homes.posting_search_labels(connection) == {}


def test_lookup_uses_latest_exact_single_legal_entity(monkeypatch):
    mock_provider(monkeypatch,[row(date='20260101',homepage='https://old.example.com'),row(name='주식회사 예시기업'),row(name='큰예시기업',ident='1101110000002')])
    result=homes.lookup('예시기업')
    assert result=={'status':'verified','id':'1101110000001','name':'주식회사 예시기업','homepage':'https://example.com'}
    assert 'test-secret' not in json.dumps(result) and '저장하면 안' not in json.dumps(result,ensure_ascii=False)


@pytest.mark.parametrize('rows,total,status',[
    ([row(name='지에프지인터네셔널')],1,'missing'),
    ([row(),row(ident='1101110000002')],2,'ambiguous'),
    ([row()],1001,'truncated'),
    ([row(date='20260101'),row(date='20261028',homepage='')],2,'no_homepage'),
])
def test_lookup_excludes_similar_names_ambiguous_entities_and_truncation(monkeypatch,rows,total,status):
    mock_provider(monkeypatch,rows,total)
    query='에프지인터네셔널' if status=='missing' else '예시기업'
    assert homes.lookup(query)=={'status':status}


def test_future_company_is_discovered_then_logo_is_reused(con,monkeypatch,tmp_path):
    registry=tmp_path/'registry.json';registry.write_text('[]');monkeypatch.setattr(homes,'REGISTRY',registry)
    db.upsert(con,'work24','1','개발자 채용','새로운기업','https://example.org/1');con.commit()
    lookups=[]
    def provider(name):
        lookups.append(name)
        return {'status':'verified','id':'1101110000001','name':name,'homepage':'https://new.example.com'}
    assert homes.discover(con,provider=provider)['stored']==1
    image=io.BytesIO();Image.new('RGB',(64,32),'blue').save(image,format='PNG')
    calls=[]
    def fetch(url,limit=logos.MAX_BYTES):
        calls.append(url)
        if url.endswith('robots.txt'):return 404,'text/plain',b'',url
        if url.endswith('.png'):return 200,'image/png',image.getvalue(),url
        return 200,'text/html',b'<img class="logo" src="/logo.png">',url
    assert logos.run(con,get=fetch)['stored']==1
    db.upsert(con,'work24','2','새 공고','새로운기업','https://example.org/2');con.commit()
    assert homes.discover(con,provider=provider)['attempted']==0
    assert logos.run(con,get=fetch)['attempted']==0
    item={'companyName':'새로운기업'};logos.attach(con,[item])
    assert item['logoUrl'].endswith('.png')
    assert lookups==['새로운기업'] and len(calls)==3
    print('new_company=1 logo=1 source_requests=3 lookup_requests=1 following_posting_requests=0')


def test_failed_lookup_retries_and_reviewed_registry_overrides_negative_cache(con,monkeypatch,tmp_path):
    registry=tmp_path/'registry.json';registry.write_text('[]');monkeypatch.setattr(homes,'REGISTRY',registry)
    db.upsert_company(con,'public_posting','1','예시기업');con.commit()
    assert homes.discover(con,provider=lambda n:{'status':'retry'},clock=lambda:1000000)['attempted']==1
    assert homes.discover(con,provider=lambda n:pytest.fail('too early'),clock=lambda:1000001)['attempted']==0
    assert homes.discover(con,provider=lambda n:{'status':'missing'},clock=lambda:1003601)['attempted']==1
    registry.write_text(json.dumps([{'id':'reviewed','name':'예시기업','homepage':'https://example.com','sourcePage':'https://example.com/about'}]),encoding='utf-8')
    assert homes.discover(con,provider=lambda n:pytest.fail('registry first'),clock=lambda:1003602)['stored']==1
    saved=con.execute("SELECT raw FROM companies WHERE source='logo_registry'").fetchone()[0]
    assert 'sourcePage' in saved


def test_posting_homepage_is_used_without_company_api(con):
    raw={'@type':'JobPosting','hiringOrganization':{'name':'예시기업','url':'https://example.com'}}
    db.upsert(con,'demoday','1','채용','예시기업','',raw=raw);con.commit()
    assert homes.discover(con,provider=lambda n:pytest.fail('existing evidence'))['attempted']==0
    assert logos.homepage_candidates(con)['예시기업']=={'https://example.com'}


def test_aliases_share_a_homepage_only_with_same_verified_identity(con):
    db.upsert_company(con,'fsc_logo_lookup','1101110000001:alias','별칭기업',homepage='https://example.com')
    db.upsert_company(con,'fsc_logo_lookup','1101110000001:main','본래기업',homepage='https://example.com');con.commit()
    owners,identities=logos.homepage_owners(con,logos.homepage_candidates(con))
    assert len(owners['https://example.com'])==1
    assert identities['별칭기업']==identities['본래기업']
    db.upsert_company(con,'fsc_logo_lookup','1101110000002:other','다른기업',homepage='https://example.com');con.commit()
    owners,_=logos.homepage_owners(con,logos.homepage_candidates(con))
    assert len(owners['https://example.com'])==2


def test_visible_company_request_wakes_worker_without_waiting_for_interval(con):
    from pathlib import Path
    database=Path(con.execute('PRAGMA database_list').fetchone()[2])
    first,priority=threading.Event(),threading.Event()
    calls=[]
    def collect(connection,**kwargs):
        calls.append(kwargs)
        first.set()
        if kwargs.get('names')=={'현재기업'}:priority.set()
    worker=logos.LogoWorker(connect=lambda:sqlite3.connect(database),collect=collect,interval=3600)
    try:
        assert first.wait(2)
        worker.request(['현재기업'])
        assert priority.wait(2)
        worker.request(['현재기업'])
        assert len([x for x in calls if x.get('names')])==1
    finally:worker.close()


def test_inline_official_logo_is_sanitized_and_logout_icon_is_not_logo():
    def fetch(url,limit=logos.MAX_BYTES):
        if url.endswith('robots.txt'):return 404,'text/plain',b'',url
        return 200,'text/html',b'<div class="logout"><svg><circle r="1"/></svg></div><a class="brand-logo" href="/"><svg viewBox="0 0 10 10" onload="bad()"><script>bad()</script><path d="M0 0L10 10"/></svg></a>',url
    data,source=logos.discover('https://example.com',fetch)
    assert b'<script' not in data and b'onload' not in data
    assert b'M0 0L10 10' in data and b'circle' not in data
    assert b'viewBox="0 0 10 10"' in data
    assert source=='https://example.com'


def test_unconfigured_lookup_does_not_skip_reviewed_companies(con,monkeypatch,tmp_path):
    registry=tmp_path/'registry.json';registry.write_text(json.dumps([{'id':'review','name':'검토기업','homepage':'https://example.com','sourcePage':'https://example.com/about'}]),encoding='utf-8');monkeypatch.setattr(homes,'REGISTRY',registry)
    for i,name in enumerate(['미확인기업','검토기업']):db.upsert_company(con,'public_posting',str(i),name)
    con.commit()
    assert homes.discover(con,provider=lambda n:{'status':'unconfigured'})['stored']==1


def test_partner_inline_logo_does_not_replace_company_header_image():
    image=io.BytesIO();Image.new('RGB',(32,32),'blue').save(image,format='PNG')
    def fetch(url,limit=logos.MAX_BYTES):
        if url.endswith('robots.txt'):return 404,'text/plain',b'',url
        if url.endswith('.png'):return 200,'image/png',image.getvalue(),url
        return 200,'text/html',b'<img class="company-logo" src="/logo.png"><section class="partner-logo"><svg><path d="M0 0L2 2"/></svg></section>',url
    data,source=logos.discover('https://example.com',fetch)
    assert data.startswith(b'\x89PNG') and source.endswith('/logo.png')


def test_moved_homepage_checks_new_robots_and_company_name():
    calls=[]
    def request(url,limit):
        calls.append(url)
        if url.endswith('robots.txt'):return 404,'text/plain',b'',None
        if url=='https://old.example.com/':return 301,'',b'','https://new.example.com/'
        return 200,'text/html',b'<title>Example Co., Ltd.</title><header>company</header>',None
    body,url,_=logos.homepage_page('https://old.example.com/',['Example'],request)
    assert url=='https://new.example.com/' and b'Example' in body
    assert calls==['https://old.example.com/robots.txt','https://old.example.com/','https://new.example.com/robots.txt','https://new.example.com/']


@pytest.mark.parametrize('target',['http://new.example.com/','https://127.0.0.1/','https://user:pass@new.example.com/'])
def test_moved_homepage_cannot_downgrade_or_access_private_network(target):
    calls=[]
    def request(url,limit):
        calls.append(url)
        if url.endswith('robots.txt'):return 404,'text/plain',b'',None
        return 301,'',b'',target
    with pytest.raises(ValueError):logos.homepage_page('https://old.example.com/',['Example'],request)
    assert len(calls)==2


def test_moved_homepage_respects_new_site_denial_before_reading_page():
    calls=[]
    def request(url,limit):
        calls.append(url)
        if url=='https://new.example.com/robots.txt':return 200,'text/plain',b'User-agent: *\nDisallow: /',None
        if url.endswith('robots.txt'):return 404,'text/plain',b'',None
        return 301,'',b'','https://new.example.com/'
    with pytest.raises(ValueError,match='수집 금지'):logos.homepage_page('https://old.example.com/',['Example'],request)
    assert 'https://new.example.com/' not in calls


def test_moved_homepage_rejects_different_company():
    def request(url,limit):
        if url.endswith('robots.txt'):return 404,'text/plain',b'',None
        if 'old.' in url:return 301,'',b'','https://new.example.com/'
        return 200,'text/html',b'<title>Another company</title>',None
    with pytest.raises(ValueError,match='기업명 확인 실패'):logos.homepage_page('https://old.example.com/',['Example'],request)


def test_unrelated_company_catalog_does_not_delay_new_employer(con,monkeypatch,tmp_path):
    registry=tmp_path/'registry.json';registry.write_text('[]');monkeypatch.setattr(homes,'REGISTRY',registry)
    for i in range(30):db.upsert_company(con,'unrelated_catalog',str(i),f'카탈로그{i}')
    db.upsert(con,'work24','new','새 채용','신규고용주','https://example.org/job');con.commit()
    calls=[]
    def provider(name):
        calls.append(name)
        return {'status':'verified','id':'1101110000001','name':name,'homepage':'https://example.com'}
    assert homes.discover(con,provider=provider,limit=1)['stored']==1
    assert calls==['신규고용주']


def test_parser_update_retries_previously_failed_logo(con,monkeypatch):
    db.upsert_company(con,'verified','one','예시기업',homepage='https://example.com');con.commit()
    def blocked(url,limit=logos.MAX_BYTES):return 200,'text/plain',b'User-agent: *\nDisallow: /',url
    assert logos.run(con,get=blocked,clock=lambda:1000000)['failed']==1
    monkeypatch.setattr(logos,'LOGO_DISCOVERY_VERSION',logos.LOGO_DISCOVERY_VERSION+1)
    assert logos.run(con,get=blocked,clock=lambda:1000001)['attempted']==1


def test_inline_data_logo_and_lazy_src_are_decoded_without_extra_request():
    import base64
    image=io.BytesIO();Image.new('RGB',(32,32),'blue').save(image,format='PNG')
    encoded=base64.b64encode(image.getvalue()).decode()
    calls=[]
    def fetch(url,limit=logos.MAX_BYTES):
        calls.append(url)
        if url.endswith('robots.txt'):
            return 404,'text/plain',b'',url
        return 200,'text/html',f'<img class="logo" src="blank.gif" data-src="data:image/png;base64,{encoded}">'.encode(),url
    data,_=logos.discover('https://example.com/',fetch)
    assert Image.open(io.BytesIO(data)).size==(32,32)
    assert len(calls)==2


def test_home_brand_mask_precedes_portfolio_client_logo():
    calls=[]
    def fetch(url,limit=logos.MAX_BYTES):
        calls.append(url)
        if url.endswith('robots.txt'):return 404,'text/plain',b'',url
        if url.endswith('brand.svg'):return 200,'image/svg+xml',b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M0 0L20 20"/></svg>',url
        return 200,'text/html',b'<a href="/" aria-label="Home"><span style="mask-image:url(/brand.svg)"></span></a><img src="/work/client/logo.png">',url
    data,source=logos.discover('https://example.com/',fetch)
    assert source=='https://example.com/brand.svg'
    assert b'path' in data and not any('/work/' in url for url in calls)


def test_reviewed_homepage_replaces_broken_declared_logo(con,monkeypatch,tmp_path):
    registry=tmp_path/'registry.json';registry.write_text(json.dumps([{'id':'verified','name':'Company','homepage':'https://example.com/','sourcePage':'https://example.com/'}]));monkeypatch.setattr(homes,'REGISTRY',registry)
    db.upsert(con,'demoday','1','Hiring','Company','https://demoday.co.kr/recruits/1',raw={'hiringOrganization':{'name':'Company','logo':'https://static.wanted.co.kr/missing.png'}});con.commit()
    assert homes.discover(con)['stored']==1
    def fetch(url,limit=logos.MAX_BYTES):
        if url.endswith('robots.txt'):return 404,'text/plain',b'',url
        if url.endswith('logo.svg'):return 200,'image/svg+xml',b'<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L20 20"/></svg>',url
        return 200,'text/html',b'<img class="logo" src="/logo.svg">',url
    assert logos.run(con,get=fetch)['stored']==1
    items=[{'companyName':'Company'}];logos.attach(con,items)
    assert items[0]['logoUrl'].endswith('.svg')


def test_broken_declared_logo_does_not_block_official_homepage_lookup(con):
    db.upsert(con,'demoday','1','채용','새기업','https://careers.example.com/1',raw={'hiringOrganization':{'name':'새기업','logo':'https://cdn.example.com/expired.png'}})
    con.commit()
    directory=logos.cache_dir(con)
    directory.mkdir(parents=True)
    (directory/'index.json').write_text(json.dumps({'새기업':{'failed':True,'kind':'posting'}}),encoding='utf-8')
    calls=[]
    def provider(name):
        calls.append(name)
        return {'status':'verified','name':name,'id':'100','homepage':'https://employer.example.com'}
    result=homes.discover(con,provider=provider)
    assert calls==['새기업']
    assert result['stored']==1
    assert logos.homepage_candidates(con)['새기업']=={'https://employer.example.com'}


def test_homepage_lookup_does_not_hold_write_lock_during_network(con):
    for name in ['기업가','기업나']:
        db.upsert_company(con,'public_posting',name,name)
    con.commit()
    calls=[]
    def provider(name):
        assert not con.in_transaction
        calls.append(name)
        return {'status':'verified','name':name,'id':name,'homepage':f'https://employer{len(calls)}.example.com'}
    assert homes.discover(con,provider=provider)['stored']==2
    assert calls==['기업가','기업나']



def test_reviewed_company_logo_does_not_require_a_nonexistent_homepage(con, monkeypatch, tmp_path):
    record = {'id':'reviewed','name':'예시기업','homepage':None,
              'sourcePage':'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1',
              'logoEvidencePage':'https://www.saramin.co.kr/zf_user/company-info/view?csn=verified',
              'logoUrl':'https://clogo.saramin.co.kr/company/logo/verified.png'}
    path = tmp_path / 'registry.json'
    path.write_text(json.dumps([record]), encoding='utf-8')
    monkeypatch.setattr(homes, 'REGISTRY', path)
    db.upsert_company(con,'public_posting','1','예시기업');con.commit()
    assert homes.discover(con,provider=lambda name:pytest.fail('검토 근거 재사용'))['stored']==1
    assert con.execute("SELECT homepage FROM companies WHERE source='logo_registry'").fetchone()[0] is None
    assert logos.posting_logos(con)['예시기업']=={record['logoUrl']}
    image=io.BytesIO();Image.new('RGB',(64,32),'blue').save(image,format='PNG')
    def fetch(url,limit=logos.MAX_BYTES):
        if url.endswith('robots.txt'):return 404,'text/plain',b'',url
        return 200,'image/png',image.getvalue(),url
    assert logos.run(con,get=fetch)['stored']==1
    items=[{'companyName':'예시기업'}];logos.attach(con,items)
    assert items[0].get('logoUrl')
