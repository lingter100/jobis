"""공개 원문의 기업명을 확인해 고용형태·로고 근거를 읽는다. URL은 출처 ID로 구성한다."""
import json
import re

from bs4 import BeautifulSoup

from . import browser_network, net
from .company_logos import logo_company_key, name_key


class BrandingUnavailable(ValueError):
    """현재 기업 영역의 식별은 끝났지만 해당 출처에 로고·홈페이지가 미등록인 경우."""


def source_allowed(url):
    from .application_resolver import cached_allowed
    cached = cached_allowed(url)
    return net.allowed(url) if cached is None else cached


def matches(actual, expected):
    return bool(actual and expected) and logo_company_key(actual) == logo_company_key(expected)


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


def saramin_organization(body, expected, url):
    """현재 채용 기업의 프로필 연결과 일치하는 로고만 허용한다."""
    from urllib.parse import parse_qs, urljoin, urlsplit

    soup = BeautifulSoup(body, 'html.parser')
    profiles = set()
    for anchor in soup.select('a[href]'):
        target = urlsplit(urljoin(url, anchor['href']))
        if target.hostname not in {'www.saramin.co.kr', 'saramin.co.kr'} or target.path != '/zf_user/company-info/view':
            continue
        if matches(anchor.get_text(' ', strip=True), expected):
            csn = parse_qs(target.query).get('csn', [])
            if len(csn) == 1:
                profiles.add(csn[0])
    if len(profiles) != 1:
        raise ValueError('현재 채용 기업 프로필 불일치')
    result = {'name': expected, 'evidenceUrl': url, 'sourceCompanyId': 'saramin:' + next(iter(profiles))}
    logos = set()
    homes = set()
    for anchor in soup.select('a[href]'):
        target = urlsplit(urljoin(url, anchor['href']))
        if target.hostname not in {'www.saramin.co.kr', 'saramin.co.kr'} or target.path != '/zf_user/company-info/view' or parse_qs(target.query).get('csn') != list(profiles):
            continue
        for image in anchor.select('img[src]'):
            logo = urljoin(url, image['src']).replace('http://', 'https://', 1)
            parsed = urlsplit(logo)
            asset = parsed.hostname == 'clogo.saramin.co.kr' and parsed.path.startswith('/company/logo/')
            asset = asset or (parsed.hostname == 'webpds.saramin.co.kr' and parsed.path.startswith('/pds/united_company/logo/'))
            if matches(image.get('alt'), expected) and asset:
                logos.add(logo)
        box = anchor.find_parent(class_='wrap_info')
        if box:
            for label in box.select('dt'):
                cell = label.find_next_sibling('dd')
                if label.get_text(strip=True) == '홈페이지' and cell:
                    homes.update(a['href'] for a in cell.select('a[href]'))
    if len(logos) == 1:
        result['logo'] = logos.pop()
    if len(homes) == 1:
        result['url'] = homes.pop()
    if not result.get('logo') and not result.get('url'):
        raise BrandingUnavailable('현재 기업의 로고·홈페이지 미등록')
    return result


def _read_saramin_fragment(source_id):
    """공개 채용 화면의 읽기 전용 HTML 요청. 인증·사용자 쿠키는 사용하지 않는다."""
    import ssl
    from urllib.parse import urlencode

    from .company_logos import PinnedHTTPS
    from .config import USER_AGENT
    url = 'https://www.saramin.co.kr/zf_user/jobs/relay/view-ajax'
    if not re.fullmatch(r'[0-9]{1,12}', source_id):
        raise ValueError('공고 번호 범위 초과')
    if not source_allowed(url):
        raise net.Disallowed('공개 기업 영역 수집 제한')
    net.throttle(url)
    connection = PinnedHTTPS('www.saramin.co.kr', timeout=8, context=ssl.create_default_context())
    try:
        connection.request('POST', '/zf_user/jobs/relay/view-ajax',
                           body=urlencode({'rec_idx': source_id, 'rec_seq': '0', 'view_type': 'mail_landing'}),
                           headers={'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded',
                                    'X-Requested-With': 'XMLHttpRequest',
                                    'Referer': 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=' + source_id})
        response = connection.getresponse()
        if response.status in (401, 403, 429):
            raise net.Disallowed('공개 기업 영역 접근 제한')
        if response.status != 200:
            raise ValueError('공개 기업 영역 응답 실패')
        body = response.read(2 * 1024 * 1024 + 1)
        if len(body) > 2 * 1024 * 1024:
            raise ValueError('공개 기업 영역 크기 초과')
        return body
    finally:
        connection.close()


def saramin_fragment(source_id, expected):
    from .company_logos import origin
    body = _read_saramin_fragment(source_id)
    soup = BeautifulSoup(body, 'html.parser')
    headers = soup.select('.jv_header[data-rec_idx]')
    if len(headers) != 1 or headers[0]['data-rec_idx'] != source_id:
        raise ValueError('공개 기업 영역 공고 번호 불일치')
    url = 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=' + source_id
    result = saramin_organization(body, expected, url)
    if result.get('url'):
        home = result['url'].replace('http://', 'https://', 1)
        try:
            origin(home)
            result['url'] = home
        except ValueError:
            del result['url']
    if not result.get('url') and not result.get('logo'):
        raise ValueError('기업 로고·홈페이지 없음')
    return result


def saramin_source_id(url):
    """고용24가 공개한 CSI 원본 번호와 사람인 공고 번호만 해석한다."""
    from urllib.parse import parse_qs, urlsplit
    parsed = urlsplit(url)
    query = parse_qs(parsed.query)
    values = []
    if parsed.hostname == 'www.work24.go.kr' and parsed.path == '/wk/a/b/1500/empDetailAuthView.do' and query.get('infoTypeCd') == ['CSI']:
        values = query.get('wantedAuthNo', [])
    elif parsed.hostname in {'www.saramin.co.kr', 'saramin.co.kr'}:
        if parsed.path == '/zf_user/jobs/relay/view':
            values = query.get('rec_idx', [])
        elif parsed.path == '/zf_user/recruit/recruit-view':
            values = query.get('idx', [])
    return values[0] if len(values) == 1 and re.fullmatch(r'[0-9]{1,12}', values[0]) else None


def work24_organization(body, expected, url):
    """고용24 자체 등록 공고의 기업 영역에서 로고·홈페이지를 읽는다."""
    from urllib.parse import parse_qs, urljoin, urlsplit
    soup = BeautifulSoup(body, 'html.parser')
    text = body.decode('utf-8', 'replace') if isinstance(body, bytes) else body
    job = re.search(r'const\s+WANTED_AUTH_NO\s*=\s*[\'\"]([A-Za-z0-9]+)[\'\"]', text)
    expected_id = parse_qs(urlsplit(url).query).get('wantedAuthNo', [])
    if not job or expected_id != [job[1]]:
        raise ValueError('고용24 공고 번호 불일치')
    source_id = re.search(r'const\s+WANTED_CUST_NO\s*=\s*[\'\"]([0-9]+)[\'\"]', text)
    results = []
    for box in soup.select('.emp_colbox_div'):
        owners = []
        for label in box.select('.corp_info_grp .tit'):
            if label.get_text(strip=True) == '기업명':
                owners.append(label.parent.get_text(' ', strip=True).removeprefix('기업명').strip())
        if len(owners) != 1 or not matches(owners[0], expected):
            continue
        result = {'name': expected, 'evidenceUrl': url}
        if source_id:
            result['sourceCompanyId'] = 'work24:' + source_id[1]
        logos = set()
        for image in box.select('img.corp_logo[src]'):
            if not matches(re.sub(r'\s*로고$', '', image.get('alt','')), expected):
                continue
            logo = urljoin(url, image['src']).replace('http://','https://',1)
            parsed = urlsplit(logo)
            if parsed.hostname in {'www.work.go.kr','work.go.kr','www.work24.go.kr'} and parsed.path in {'/framework/filedownload/getImage.do','/cm/framework/filedownload/getImage.do'}:
                logos.add(logo)
        homes = {a['href'] for a in box.select('a[href]') if a.get_text(strip=True) == '홈페이지'}
        if len(logos) == 1:
            result['logo'] = logos.pop()
        if len(homes) == 1:
            result['url'] = homes.pop()
        if result.get('logo') or result.get('url'):
            results.append(result)
    if len(results) != 1:
        raise ValueError('고용24 기업명 일치 로고·홈페이지 없음')
    return results[0]


def jobkorea_organization(body, expected, url, read):
    """현재 공고의 CORP_INFO 데이터로 연결된 기업 프로필만 읽는다."""
    from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit

    job = re.fullmatch(r'/Recruit/GI_Read/([0-9]+)', urlsplit(url).path, re.IGNORECASE)
    if not job:
        raise ValueError('채용 공고 번호 없음')
    soup = BeautifulSoup(body, 'html.parser')
    chunks = []
    for script in soup.select('script'):
        match = re.fullmatch(r'self\.__next_f\.push\((\[.*\])\);?', script.get_text(), re.DOTALL)
        if match:
            try:
                payload = json.loads(match[1])
                if len(payload) > 1 and isinstance(payload[1], str):
                    chunks.append(payload[1])
            except (ValueError, TypeError):
                pass
    stream = ''.join(chunks)
    profiles = set()
    for match in re.finditer(r'\{"mutations":\[\],"queries":', stream):
        try:
            state, _ = json.JSONDecoder().raw_decode(stream[match.start():])
            members = set()
            for query in state.get('queries', []):
                if query.get('queryKey') == ['JOBS', job[1]]:
                    member = str(((query.get('state', {}).get('data') or {}).get('base') or {}).get('memberSystemNo', ''))
                    if re.fullmatch(r'[1-9][0-9]{0,11}', member):
                        members.add(member)
            for query in state.get('queries', []):
                if query.get('queryKey') != ['CORP_INFO', job[1]]:
                    continue
                company = query.get('state', {}).get('data') or {}
                info = company.get('top1000Companies') or {}
                number, index = str(info.get('uniqueCompanyNo', '')), str(info.get('id', ''))
                if matches((company.get('base') or {}).get('name'), expected) and number.isdigit() and index.isdigit():
                    profiles.add(f'https://www.jobkorea.co.kr/company/{number}/?C_IDX={index}')
                elif matches((company.get('base') or {}).get('name'), expected) and len(members) == 1:
                    # 일반 기업은 top1000Companies가 없다. 같은 공고의 기업 회원 ID로 공개 프로필을 확인한다.
                    profiles.add('https://www.jobkorea.co.kr/Recruit/Co_Read/C/' + next(iter(members)))
        except (ValueError, TypeError, AttributeError):
            continue
    if len(profiles) != 1:
        raise ValueError('현재 공고의 기업 프로필 없음')
    profile = profiles.pop()
    content, final = read(profile)
    if urlsplit(final).hostname != 'www.jobkorea.co.kr' or urlsplit(final).path.rstrip('/') != urlsplit(profile).path.rstrip('/'):
        raise ValueError('기업 프로필 이동 불일치')
    soup = BeautifulSoup(content, 'html.parser')
    if not any(matches(node.get_text(' ', strip=True), expected) for node in soup.select('.company-header-branding-body .name')):
        raise ValueError('기업 프로필 이름 불일치')
    logos = set()
    for image in soup.select('img[src][alt]'):
        if not matches(re.sub(r'\s*로고$', '', image['alt']), expected):
            continue
        logo = urlsplit(urljoin(final, image['src']).replace('http://', 'https://', 1))
        if logo.hostname == 'imgs.jobkorea.co.kr' and '/Co_Logo/Logo/' in logo.path:
            logos.add(logo._replace(query=urlencode([(k,v) for k,v in parse_qsl(logo.query) if k != 'v'])).geturl())
    if len(logos) != 1:
        raise ValueError('기업 프로필의 실제 로고 없음')
    namespace = 'jobkorea-member:' if '/Recruit/Co_Read/C/' in urlsplit(profile).path else 'jobkorea:'
    return {'name': expected, 'logo': logos.pop(), 'evidenceUrl': final,
            'sourceCompanyId': namespace + urlsplit(profile).path.rstrip('/').rsplit('/', 1)[1]}


def rendered_saramin_branding(url, expected):
    """공개 채용 화면의 동적 기업 영역을 읽는다. 지원·로그인 동작은 실행하지 않는다."""
    from urllib.parse import urlsplit

    from playwright.sync_api import Error as BrowserError
    from playwright.sync_api import sync_playwright

    from .application_resolver import public_url
    from .company_logos import public_ip
    url = public_url(url)
    host = urlsplit(url).hostname
    if host not in {'www.saramin.co.kr', 'saramin.co.kr'} or not source_allowed(url):
        raise ValueError('공개 채용 화면만 허용')
    public_ip(host)
    try:
        with sync_playwright() as runtime:
            try:
                browser = browser_network.launch(runtime.chromium, headless=True)
            except BrowserError:
                browser = browser_network.launch(runtime.chromium, channel='chrome', headless=True)
            try:
                context = browser.new_context(user_agent=net.USER_AGENT, accept_downloads=False)
                checked = {host}
                def route_request(route):
                    request = route.request
                    parsed = urlsplit(request.url)
                    if parsed.scheme != 'https' or request.resource_type in {'image', 'font', 'media'}:
                        route.abort()
                        return
                    try:
                        if parsed.hostname not in checked:
                            public_ip(parsed.hostname)
                            checked.add(parsed.hostname)
                        if request.is_navigation_request() and not source_allowed(request.url):
                            route.abort()
                            return
                    except (ValueError, OSError):
                        route.abort()
                        return
                    route.continue_()
                context.route('**/*', route_request)
                page = context.new_page()
                net.throttle(url)
                page.goto(url, wait_until='domcontentloaded', timeout=20000)
                page.locator('.wrap_info a[href*="/company-info/view?"]').first.wait_for(state='attached', timeout=10000)
                final = public_url(page.url)
                if urlsplit(final).hostname not in {'www.saramin.co.kr', 'saramin.co.kr'}:
                    raise ValueError('원본 채용 사이트 이탈')
                return saramin_organization(page.content(), expected, final)
            finally:
                browser.close()
    except BrowserError:
        raise ValueError('공개 기업 로고 화면 조회 실패') from None


def kosmes_organization(body, expected, url, read):
    """공고 화면이 공개 조회하는 기업정보에서 동일 사업자·기업의 홈페이지만 읽는다."""
    from urllib.parse import urlsplit

    parsed = urlsplit(url)
    if parsed.hostname != 'job.kosmes.or.kr' or not re.fullmatch(r'/(?:cmmn/)?jopblanc/view\.do', parsed.path):
        raise ValueError('중진공 공고 경로 불일치')
    soup = BeautifulSoup(body, 'html.parser')
    identities = set()
    for script in soup.select('script:not([src])'):
        identities.update(re.findall(r"getEnpinfo\(\s*['\"]([0-9]{10})['\"]\s*,", script.get_text()))
    if len(identities) != 1:
        raise ValueError('중진공 기업 식별자 확인 필요')
    identity = identities.pop()
    endpoint = 'https://job.kosmes.or.kr/cmmn/kedex/getEnpinfo.do?bzno=' + identity
    payload, final = read(endpoint)
    if final != endpoint:
        raise ValueError('기업정보 조회 경로 변경')
    data = json.loads(payload)
    ked = ((data.get('enpinfo') or {}).get('KED') or {})
    header = ked.get('HEADER') or {}
    company = (ked.get('CONTENTS') or {}).get('ENPintr0000') or {}
    if header.get('errcd') != '00' or str(header.get('bzno')) != identity or str(company.get('bzno')) != identity:
        raise ValueError('기업정보 식별자 불일치')
    if not any(matches(company.get(field), expected) for field in ('enp_nm', 'enp_nm_trd')):
        raise ValueError('기업정보 기업명 불일치')
    home = company.get('hpage_url')
    if not isinstance(home, str) or not home.strip() or home.strip() == '-':
        raise ValueError('기업 홈페이지 없음')
    return {'name': expected, 'url': home.strip(), 'sourceCompanyId': 'kosmes:' + identity}


def branding(url, expected, *, read=None):
    """원본 공고의 기업명이 일치하는 조직 로고만 읽는다. 사이트 헤더 로고는 사용하지 않는다."""
    from urllib.parse import urljoin, urlsplit

    from . import application_resolver
    from .company_logos import origin
    if not name_key(expected) or expected in {"회사명 미표기", "기관명 미표기"}:
        raise ValueError("기업명 확인 필요")
    read = read or application_resolver.page
    current = application_resolver.public_url(url)
    source_id = saramin_source_id(current)
    if source_id and read is application_resolver.page:
        import http.client
        try:
            return saramin_fragment(source_id, expected)
        except BrandingUnavailable:
            # 같은 기업 영역의 정적/브라우저 읽기를 반복하지 않는다. 호출자는 다른 출처를 보완한다.
            raise
        except (ValueError, OSError, http.client.HTTPException):
            # 공개 영역이 없는 이전 형식은 기존 원문·브라우저 읽기로 확인한다.
            pass
    visited = set()
    for _ in range(3):
        if current in visited:
            break
        visited.add(current)
        body, final = read(current)
        final = application_resolver.public_url(final)
        soup = BeautifulSoup(body, "html.parser")
        organizations = []
        if urlsplit(final).hostname == 'job.kosmes.or.kr':
            try:
                organizations.append(kosmes_organization(body, expected, final, read))
            except (ValueError, OSError, net.Disallowed, TypeError, AttributeError):
                pass
        if urlsplit(final).hostname == 'www.work24.go.kr':
            try:
                organizations.append(work24_organization(body, expected, final))
            except ValueError:
                pass
        if urlsplit(final).hostname == 'www.jobkorea.co.kr':
            try:
                organizations.append(jobkorea_organization(body, expected, final, read))
            except (ValueError, OSError, net.Disallowed):
                pass
        if urlsplit(final).hostname in {'www.wanted.co.kr', 'wanted.co.kr'}:
            boot = soup.select_one('script#__NEXT_DATA__')
            try:
                initial = json.loads(boot.get_text())['props']['pageProps']['initialData'] if boot else {}
                company = initial.get('company') or {}
                job = re.fullmatch(r'/wd/([0-9]+)', urlsplit(final).path)
                if job and str(initial.get('id')) == job[1] and matches(company.get('company_name'), expected):
                    organizations.append({'name': expected, 'logo': company.get('logo_image'),
                                          'sourceCompanyId': 'wanted:' + str(company.get('company_id')) if company.get('company_id') else None})
            except (ValueError, TypeError, KeyError, AttributeError):
                pass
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
            try:
                organizations.append(saramin_organization(body, expected, final))
            except ValueError:
                if matches(owner, expected) and read is application_resolver.page:
                    try:
                        organizations.append(rendered_saramin_branding(final, expected))
                    except (ValueError, OSError, net.Disallowed):
                        pass
        verified = []
        homepages = []
        for company in organizations:
            home = company.get('url') or company.get('sameAs')
            if isinstance(home,str) and home.strip():
                if not home.startswith(('http://','https://')):home='https://'+home
                home=home.replace('http://','https://',1)
                try:
                    origin(home)
                    evidence = {'name':expected,'url':home,'evidenceUrl':final}
                    if company.get('sourceCompanyId'):
                        evidence['sourceCompanyId'] = company['sourceCompanyId']
                    homepages.append(evidence)
                except ValueError:pass
            logo = company.get('logo')
            if isinstance(logo,dict):
                logo=logo.get('contentUrl') or logo.get('url')
            if not isinstance(logo,str) or logo.strip().lower() in {'', 'none', 'null', 'undefined', '-'}:
                continue
            try:
                logo=urljoin(final,logo).replace('http://','https://',1)
                origin(logo,asset=True)
            except ValueError:
                continue
            result={'name':expected,'logo':logo,'evidenceUrl':final}
            if company.get('sourceCompanyId'):
                result['sourceCompanyId'] = company['sourceCompanyId']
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
    if not re.fullmatch(r'[a-z0-9-]+\.recruiter\.co\.kr',host or '') or not source_allowed(url):
        raise ValueError('공개 채용 화면만 허용')
    public_ip(host)
    captured=[]
    following=False
    checked={host}
    with sync_playwright() as runtime:
        try:
            browser=browser_network.launch(runtime.chromium,headless=True)
        except BrowserError:
            # 기존 설치 Chrome을 별도 임시 프로필로 이용한다. 사용자 세션은 읽지 않는다.
            browser=browser_network.launch(runtime.chromium,channel='chrome',headless=True)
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
            if urlsplit(intro).hostname!=host or not source_allowed(intro):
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
