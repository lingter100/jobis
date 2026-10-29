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
        verified = []
        for company in organizations:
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
