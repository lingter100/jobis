"""공개 원문의 기업명을 확인해 고용형태·로고 근거를 읽는다. URL은 출처 ID로 구성한다."""
import json
import re

from bs4 import BeautifulSoup

from . import net
from .company_logos import name_key


def matches(actual, expected):
    from app.job_postings import clean_company
    return bool(actual and expected) and name_key(clean_company(actual)) == name_key(clean_company(expected))


def alio_fields(text, expected):
    soup = BeautifulSoup(text, "html.parser")
    if not any(matches(h.get_text(" ", strip=True), expected) for h in soup.select("h2")):
        raise ValueError("원문 기관명 불일치")
    result = {}
    for heading in soup.select("th"):
        label = heading.get_text(" ", strip=True)
        cell = heading.find_next_sibling("td")
        if cell and label in ("고용형태", "채용구분"):
            result["hireTypeNmLst" if label == "고용형태" else "recrutSeNm"] = cell.get_text(" ", strip=True)
    return result


def demoday_fields(text, expected):
    soup = BeautifulSoup(text, "html.parser")
    for script in soup.select('script[type="application/ld+json"]'):
        try:
            value = json.loads(script.string or script.get_text())
        except ValueError:
            continue
        values = value if isinstance(value, list) else [value]
        for data in values:
            if not isinstance(data, dict) or data.get("@type") != "JobPosting":
                continue
            company = data.get("hiringOrganization")
            if isinstance(company, dict) and matches(company.get("name"), expected):
                data = dict(data)
                links = {match.group(1) for a in soup.select('a[href]') if '지원' in a.get_text() and (match := re.fullmatch(r'https://www\.wanted\.co\.kr/wd/([0-9]+)(?:\?[^#]*)?',a['href']))}
                if len(links)==1:
                    data['originalApplyUrl'] = 'https://www.wanted.co.kr/wd/'+next(iter(links))
                return data
    raise ValueError("원문 기업명 일치 공고 없음")


def rallit_fields(data, source_id, expected):
    if not isinstance(data, dict) or str(data.get("id")) != str(source_id) or not matches(data.get("companyName"), expected):
        raise ValueError("원문 기업명/공고 번호 불일치")
    return data


def read(source, source_id, expected):
    if not re.fullmatch(r"[0-9]{1,12}", str(source_id)):
        raise ValueError("출처 번호 범위 초과")
    if source == "rallit":
        url = f"https://b2c-api.rallit.com/client/api/v1/position/{source_id}"
    elif source == "demoday":
        url = f"https://demoday.co.kr/recruits/{source_id}"
    elif source in ("alio_web", "alio_api", "alio_gap"):
        url = f"https://job.alio.go.kr/recruitview.do?idx={source_id}"
    else:
        raise ValueError("직접 보완 미지원 출처")
    response = net.get(url)
    response.raise_for_status()
    if len(response.content) > 8 * 1024 * 1024:
        raise ValueError("원문 크기 범위 초과")
    if source == "rallit":
        return rallit_fields(response.json().get("data"), source_id, expected)
    if source == "demoday":
        return demoday_fields(response.text, expected)
    from .company_logos import alio_ci_url
    result = alio_fields(response.text, expected)
    try:
        result.update(employerLogo=alio_ci_url(response.text), employerName=expected)
    except (ValueError, OSError, net.Disallowed):
        pass
    return result


def original_apply_url(source, raw):
    """원문 지원 버튼에서 확인한 원티드 공고 주소만 허용한다."""
    url = raw.get('originalApplyUrl') if source=='demoday' and isinstance(raw,dict) else None
    return url if isinstance(url,str) and re.fullmatch(r'https://www\.wanted\.co\.kr/wd/[0-9]+',url) else None


def branding(url, expected, *, read=None):
    """원본 공고의 기업명이 일치하는 조직 로고만 읽는다. 사이트 헤더 로고는 사용하지 않는다."""
    from urllib.parse import urljoin, urlsplit

    from . import application_resolver
    from .company_logos import origin
    if len(name_key(expected)) < 2 or expected in {"회사명 미표기", "기관명 미표기"}:
        raise ValueError("기업명 확인 필요")
    read = read or application_resolver.page
    current = application_resolver.public_url(url)
    visited = set()
    for _ in range(3):
        if current in visited:
            break
        visited.add(current)
        body, final = read(current)
        final = application_resolver.public_url(final)
        soup = BeautifulSoup(body, "html.parser")
        organizations = []
        for node in soup.select('script[type="application/ld+json"]'):
            try:
                payload = json.loads(node.get_text())
            except ValueError:
                continue
            values = payload if isinstance(payload, list) else [payload]
            for row in values:
                if isinstance(row, dict) and isinstance(row.get('@graph'), list):
                    values = [*values, *row['@graph']]
            for row in values:
                if isinstance(row, dict) and row.get('@type') == 'JobPosting':
                    company = row.get('hiringOrganization')
                    if isinstance(company, dict) and matches(company.get('name'), expected):
                        organizations.append(company)
        if urlsplit(final).hostname in {'rndjob.or.kr','www.rndjob.or.kr'}:
            for box in soup.select('.r_box'):
                name = box.select_one('.company_box .name')
                images = box.select('.logo_box img[src*="/upload_file/emp/logo/"]')
                if name and matches(name.get_text(' ', strip=True),expected) and len(images)==1:
                    home = next((label.find_next_sibling('dd').select_one('a[href]')['href'] for label in box.select('.company_box dt') if label.get_text(strip=True)=='홈페이지' and label.find_next_sibling('dd') and label.find_next_sibling('dd').select_one('a[href]')), None)
                    organizations.append({'name':expected,'logo':urljoin(final,images[0]['src']),'url':home})
        if (urlsplit(final).hostname or '').endswith('.career.greetinghr.com'):
            boot = soup.select_one('script#__NEXT_DATA__')
            if boot:
                try:
                    page_props = json.loads(boot.get_text()).get('props',{}).get('pageProps',{})
                    design = (page_props.get('careerBootInfo') or {}).get('design') or {}
                    owner = (design.get('footer') or {}).get('companyName') or (design.get('header') or {}).get('companyName')
                    # 가운데점 표기만 정규화하며 지점·부분 일치는 허용하지 않는다.
                    from app.job_postings import clean_company
                    if isinstance(owner,str) and name_key(clean_company(owner)).replace('·','') == name_key(clean_company(expected)).replace('·',''):
                        logo = (design.get('header') or {}).get('logoUrl')
                        if isinstance(logo,str):
                            organizations.append({'name':expected,'logo':logo})
                except (ValueError,TypeError,AttributeError):
                    pass
        if urlsplit(final).hostname in {'www.saramin.co.kr','saramin.co.kr'}:
            description = soup.select_one('meta[name="description"]')
            description = description.get('content','') if description else ''
            owner = description.split(',',1)[0].strip()
            home = re.search(r'홈페이지\s*:\s*(https?://[^\s,]+)',description)
            if matches(owner,expected) and home:
                organizations.append({'name':expected,'url':home[1]})
        verified = []
        homepages = []
        for company in organizations:
            home = company.get('url') or company.get('sameAs')
            if isinstance(home,str) and home.strip():
                if not home.startswith(('http://','https://')):home='https://'+home
                home=home.replace('http://','https://',1)
                try:
                    origin(home)
                    homepages.append({'name':expected,'url':home,'evidenceUrl':final})
                except ValueError:pass
            logo = company.get('logo')
            if isinstance(logo,dict):
                logo=logo.get('contentUrl') or logo.get('url')
            if not isinstance(logo,str) or not logo.strip():
                continue
            try:
                logo=urljoin(final,logo).replace('http://','https://',1)
                origin(logo,asset=True)
            except ValueError:
                continue
            result={'name':expected,'logo':logo,'evidenceUrl':final}
            home=company.get('url') or company.get('sameAs')
            if isinstance(home,str) and home.strip():
                if not home.startswith(('http://','https://')):
                    home='https://'+home
                home=home.replace('http://','https://',1)
                try:
                    origin(home)
                    result['url']=home
                except ValueError:
                    pass
            verified.append(result)
        if verified and len({value['logo'] for value in verified})==1:
            return verified[0]
        if not verified and len({value['url'] for value in homepages})==1:
            return homepages[0]
        if read is application_resolver.page and re.fullmatch(r'[a-z0-9-]+\.recruiter\.co\.kr', urlsplit(final).hostname or ''):
            return rendered_employer_homepage(final,expected)
        if urlsplit(final).hostname not in application_resolver.HUBS:
            break
        from app.job_postings import clean_company
        if name_key(clean_company(expected)) not in name_key(soup.get_text(' ',strip=True)):
            break
        links=application_resolver.candidates(body,final)
        if len(links)!=1:
            break
        current=links[0]
    raise ValueError('기업명이 일치하는 원본 로고 없음')


def _rendered_employer_homepage(url, expected):
    """JS 그룹 채용 화면의 정확한 계열사 소개 버튼이 연결한 공식 주소만 읽는다."""
    from urllib.parse import urljoin, urlsplit

    from playwright.sync_api import Error as BrowserError
    from playwright.sync_api import sync_playwright

    from .application_resolver import public_url
    from .company_logos import public_ip
    url=public_url(url)
    host=urlsplit(url).hostname
    if not re.fullmatch(r'[a-z0-9-]+\.recruiter\.co\.kr',host or '') or not net.allowed(url):
        raise ValueError('공개 채용 화면만 허용')
    public_ip(host)
    captured=[]
    following=False
    checked={host}
    with sync_playwright() as runtime:
        try:
            browser=runtime.chromium.launch(headless=True)
        except BrowserError:
            # 기존 설치 Chrome을 별도 임시 프로필로 이용한다. 사용자 세션은 읽지 않는다.
            browser=runtime.chromium.launch(channel='chrome',headless=True)
        try:
            context=browser.new_context(user_agent=net.USER_AGENT if hasattr(net,'USER_AGENT') else 'B103JobCollector/0.1',accept_downloads=False)
            def route_request(route):
                request=route.request
                target=request.url
                parsed=urlsplit(target)
                if parsed.scheme not in {'http','https'}:
                    route.abort()
                    return
                try:
                    top_navigation=request.is_navigation_request() and request.frame.parent_frame is None
                except BrowserError:
                    # 새 창의 첫 요청은 프레임 생성 전에 관측될 수 있다.
                    top_navigation=request.is_navigation_request()
                if top_navigation and parsed.hostname!=host:
                    if following:
                        try:
                            target=public_url(target.replace('http://','https://',1))
                            public_ip(urlsplit(target).hostname)
                            captured.append(target)
                        except (ValueError,OSError):pass
                    # 공식 주소 확인까지만 하고 외부 페이지는 HTTP 수집기의 검증으로 넘긴다.
                    route.abort()
                    return
                try:
                    if parsed.hostname not in checked:
                        public_ip(parsed.hostname)
                        checked.add(parsed.hostname)
                except (ValueError,OSError):
                    route.abort()
                    return
                if request.resource_type in {'image','font','media'}:
                    route.abort()
                else:
                    route.continue_()
            context.route('**/*',route_request)
            page=context.new_page()
            net.throttle(url)
            page.goto(url,wait_until='domcontentloaded',timeout=20000)
            introduction=page.get_by_role('link',name=re.compile(r'회사\s*소개|기업\s*소개',re.IGNORECASE)).first
            introduction.wait_for(state='attached',timeout=8000)
            intro=urljoin(url,introduction.get_attribute('href') or '')
            if urlsplit(intro).hostname!=host or not net.allowed(intro):
                raise ValueError('회사 소개 출처 확인 실패')
            net.throttle(intro)
            page.goto(intro,wait_until='domcontentloaded',timeout=15000)
            page.get_by_role('button',name=re.compile(r'더\s*알아보기|홈페이지')).first.wait_for(state='attached',timeout=8000)
            for button in page.get_by_role('button').all():
                label=button.inner_text().strip()
                owner=re.sub(r'\s*(?:더\s*알아보기|공식\s*홈페이지|홈페이지|더보기)\s*$','',label)
                if owner==label or not matches(owner,expected):continue
                following=True
                button.click(timeout=5000,no_wait_after=True)
                for _ in range(30):
                    if captured:break
                    page.wait_for_timeout(100)
                break
            if len(set(captured))!=1:
                raise ValueError('정확한 기업의 공식 주소 없음')
            return {'name':expected,'url':captured[0],'evidenceUrl':intro}
        finally:
            browser.close()


def rendered_employer_homepage(url, expected):
    from playwright.sync_api import Error as BrowserError
    try:
        return _rendered_employer_homepage(url, expected)
    except BrowserError:
        raise ValueError('공개 기업 소개 화면 조회 실패') from None
