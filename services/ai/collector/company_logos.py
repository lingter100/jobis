"""기업 DB의 단일 공식 홈페이지에서 로고·아이콘을 확보한다. 조회 API는 저장 파일만 제공한다."""
import base64
import copy
import hashlib
import http.client
import io
import ipaddress
import json
import os
import re
import socket
import ssl
import threading
import time
import unicodedata
from contextlib import closing, contextmanager
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, unquote_to_bytes, urljoin, urlsplit
from xml.etree import ElementTree

import httpx
from PIL import Image

from . import db, net
from .config import USER_AGENT

MAX_BYTES = 2 * 1024 * 1024
LOGO_DISCOVERY_VERSION = 11
BRANDING_DISCOVERY_VERSION = 11
BLOCKED_HOSTS = ("work24.go.kr", "saramin.co.kr", "jobkorea.co.kr", "wanted.co.kr", "greetinghr.com", "recruiter.co.kr")


def sanitize_svg(data):
    """로고 벡터는 도형만 보존한다. 실행 요소·이벤트·외부 참조·문서 엔터티를 제외한다."""
    if len(data) > MAX_BYTES or re.search(br"<!DOCTYPE|<!ENTITY", data, re.IGNORECASE):
        raise ValueError("안전하지 않은 SVG")
    root = ElementTree.fromstring(data)
    if root.tag not in ("svg", "{http://www.w3.org/2000/svg}svg") or len(list(root.iter())) > 3000:
        raise ValueError("로고 SVG 범위 초과")
    tags = {"svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "use", "symbol", "title", "desc", "style", "pattern"}
    attrs = {"id", "class", "d", "fill", "fill-rule", "fill-opacity", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-opacity", "viewBox", "width", "height", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "points", "transform", "opacity", "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "clip-path", "clip-rule", "mask", "preserveAspectRatio", "style", "href"}
    def safe(value):
        return not re.search(r"@|expression|javascript:|(?:https?|data):|url\(\s*[^#]", value, re.IGNORECASE)
    for parent in list(root.iter()):
        for child in list(parent):
            if child.tag.split("}")[-1] not in tags:
                parent.remove(child)
        if parent.tag.split("}")[-1] == "style" and not safe(parent.text or ""):
            parent.text = ""
        for key, value in list(parent.attrib.items()):
            name = key.split("}")[-1]
            if name not in attrs or not safe(value) or (name == "href" and not value.startswith("#")):
                del parent.attrib[key]
    if root.tag == "svg":
        root.set("xmlns", "http://www.w3.org/2000/svg")
    return ElementTree.tostring(root, encoding="utf-8")


def name_key(name):
    text = re.sub(r"\s", "", unicodedata.normalize("NFKC", name or ""))
    return re.sub(r"^(?:주식회사|\(주\))+|(?:주식회사|\(주\))+$", "", text).lower()


def origin(url, *, asset=False):
    u = urlsplit(url)
    host = (u.hostname or "").encode("idna").decode("ascii").lower()
    if u.scheme != "https" or u.username or u.password or u.port not in (None, 443):
        raise ValueError("HTTPS 공개 홈페이지만 허용")
    if not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", host):
        raise ValueError("공개 도메인 필요")
    if host.endswith((".local", ".internal", ".localhost", ".test", ".invalid")):
        raise ValueError("내부 도메인 제외")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        pass
    else:
        if not address.is_global:
            raise ValueError("비공개 주소 차단")
    verified_asset_host = asset and host in {"static.wanted.co.kr", "opening-attachments.greetinghr.com"}
    verified_asset_host = verified_asset_host or (asset and host == 'clogo.saramin.co.kr' and (u.path.startswith('/company/logo/') or u.path == '/robots.txt'))
    verified_asset_host = verified_asset_host or (asset and host == 'webpds.saramin.co.kr' and (u.path.startswith('/pds/united_company/logo/') or u.path == '/robots.txt'))
    verified_asset_host = verified_asset_host or (asset and host == 'imgs.jobkorea.co.kr' and ('/Co_Logo/Logo/' in u.path or u.path == '/robots.txt'))
    verified_asset_host = verified_asset_host or (asset and host == 'www.work24.go.kr' and u.path in {'/robots.txt','/framework/filedownload/getImage.do','/cm/framework/filedownload/getImage.do'})
    if not verified_asset_host and any(host == h or host.endswith("." + h) for h in BLOCKED_HOSTS):
        raise ValueError("채용 플랫폼 로고 제외")
    return "https://" + host.removeprefix("www.")


def public_ip(host):
    addresses = {item[4][0] for item in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
    if not addresses or any(not ipaddress.ip_address(ip).is_global for ip in addresses):
        raise ValueError("비공개 주소 차단")
    return min(addresses)


class PinnedHTTPS(http.client.HTTPSConnection):
    """검증한 IP로 연결하며 원래 도메인으로 TLS 인증서를 검증한다."""
    def connect(self):
        ip = public_ip(self.host)
        raw = socket.create_connection((ip, self.port), self.timeout)
        try:
            self.sock = self._context.wrap_socket(raw, server_hostname=self.host)
        except Exception:
            raw.close()
            raise


def robots_url(url):
    """식별자 정규화와 별개로 실제 요청 호스트의 www를 보존한다."""
    origin(url, asset=True)
    return "https://" + urlsplit(url).hostname.encode("idna").decode("ascii") + "/robots.txt"


def request_target(url):
    """HTTP 경로는 기존 이스케이프를 보존하고 한글·공백만 전송 가능하게 인코딩한다."""
    u = urlsplit(url)
    path = quote(u.path or "/", safe="/%:@!$&'()*+,;=-._~")
    query = quote(u.query, safe="%/?@:!$&'()*+,;=-._~")
    return path + ("?" + query if query else "")


def fetch(url, limit=MAX_BYTES):
    """리다이렉트마다 공개 주소를 재검증하고 응답을 제한한다. 프록시·인증·쿠키를 쓰지 않는다."""
    initial = origin(url, asset=True)
    for _ in range(4):
        if origin(url, asset=True) != initial:
            raise ValueError("다른 호스트 리다이렉트 제외")
        u = urlsplit(url)
        net.throttle(url)
        con = PinnedHTTPS(u.hostname, timeout=8, context=ssl.create_default_context())
        try:
            con.request("GET", request_target(url),
                        headers={"User-Agent": USER_AGENT, "Accept-Encoding": "identity"})
            response = con.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                location = response.getheader("Location")
                if not location:
                    raise ValueError("잘못된 리다이렉트")
                url = urljoin(url, location)
                continue
            data = response.read(limit + 1)
            if len(data) > limit:
                raise ValueError("응답 크기 초과")
            return response.status, response.getheader("Content-Type", ""), data, url
        finally:
            con.close()
    raise ValueError("리다이렉트 횟수 초과")


def fetch_once(url, limit=MAX_BYTES):
    """리다이렉트를 실행하지 않고 공개 HTTPS 한 단계만 읽는다."""
    origin(url, asset=True)
    u = urlsplit(url)
    net.throttle(url)
    con = PinnedHTTPS(u.hostname, timeout=8, context=ssl.create_default_context())
    try:
        con.request("GET", request_target(url), headers={"User-Agent":USER_AGENT,"Accept-Encoding":"identity"})
        response = con.getresponse()
        if response.status in (301,302,303,307,308):
            return response.status, "", b"", response.getheader("Location")
        data = response.read(limit+1)
        if len(data)>limit:
            raise ValueError("응답 크기 초과")
        return response.status, response.getheader("Content-Type", ""), data, None
    finally:
        con.close()


def company_page_matches(page, names):
    from bs4 import BeautifulSoup

    from app.job_postings import clean_company

    from .orgmap import ENG_LEGAL
    soup = BeautifulSoup(page,"html.parser")
    labels = [node.get_text(" ",strip=True) for node in soup.select("title,h1")]
    labels += [node.get("content","") for node in soup.select('meta[property="og:site_name"]')]
    for label in labels:
        for name in names:
            value = ENG_LEGAL.sub(" ",clean_company(name)).strip(" ,.-")
            if len(value)<2:
                continue
            pattern = r"(?<![a-zA-Z0-9가-힣])"+r"\s*".join(re.escape(char) for char in value if not char.isspace())+r"(?![a-zA-Z0-9가-힣])"
            if re.search(pattern,label,re.IGNORECASE):
                return True
    return False


def homepage_page(homepage, names, request=fetch_once):
    """홈페이지 이전은 각 공개 HTTPS 호스트의 robots와 최종 회사 표시를 대조한다."""
    initial = origin(homepage)
    url = homepage
    for _ in range(4):
        base = origin(url)
        robot = robots_url(url)
        for redirect in range(4):
            status, _, body, location = request(robot,65536)
            if status not in (301,302,303,307,308):
                break
            if not location or redirect==3:
                raise ValueError("robots 확인 불가")
            robot = urljoin(robot,location)
            origin(robot)
        if status>=500 or status==429:
            raise ValueError("robots 확인 불가")
        rules = net.parse_robots(body.decode("utf-8","replace")) if status==200 else {}
        parsed = urlsplit(url)
        if not net.rules_allow(rules,unquote(parsed.path or "/")+("?"+parsed.query if parsed.query else "")):
            raise ValueError("홈페이지 수집 금지")
        status, ctype, body, location = request(url,4*MAX_BYTES)
        if status in (301,302,303,307,308):
            if not location:
                raise ValueError("잘못된 리다이렉트")
            url = urljoin(url,location)
            origin(url)
            continue
        if status!=200 or "html" not in ctype.lower():
            raise ValueError("공식 홈페이지 확인 실패")
        # 실행하지 않고, 단일 정적 URL 이동 선언만 일반 리다이렉트처럼 검증한다.
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(body,"html.parser")
        redirects = []
        for script in soup.select('script:not([src])'):
            match = re.fullmatch(r"\s*(?:window\.)?location\.(?:replace|assign)\(\s*['\"]([^'\"]+)['\"]\s*\)\s*;?\s*",script.get_text())
            if match:redirects.append(urljoin(url,match[1]))
        if len(set(redirects)) == 1 and not soup.select('img,svg'):
            target = redirects[0]
            origin(target)
            if target == url:raise ValueError("홈페이지 이동 순환")
            url = target
            continue
        if base!=initial and not company_page_matches(body,names):
            raise ValueError("이전된 홈페이지 기업명 확인 실패")
        return body,url,rules
    raise ValueError("리다이렉트 횟수 초과")


class LogoHTML(HTMLParser):
    def __init__(self):
        super().__init__()
        self.logos, self.icons = [], []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "img" and re.search(r"logo|로고", " ".join(a.get(k) or "" for k in ("alt", "id", "class", "src")), re.IGNORECASE):
            self.logos.append(a.get("data-src") or a.get("data-lazy-src") or a.get("data-original") or a.get("src", ""))
        if tag == "link" and any("icon" in rel for rel in (a.get("rel") or "").lower().split()):
            self.icons.append(a.get("href", ""))


def discover(homepage, get=fetch, *, names=(), request=None):
    """같은 공식 호스트의 로고·아이콘만 받는다. OG 배너·공고 본문 이미지는 로고로 간주하지 않는다."""
    base = origin(homepage)
    if request is not None or get is fetch:
        body, final, rules = homepage_page(homepage,names,request=request or fetch_once)
        base = origin(final)
        def permitted(url):
            u = urlsplit(url)
            return origin(url)==base and net.rules_allow(rules,unquote(u.path or "/")+("?"+u.query if u.query else ""))
    else:
        status, _, robot_data, robot_url = get(robots_url(homepage), 65536)
        if origin(robot_url) != base or status >= 500 or status == 429:
            raise ValueError("robots 확인 불가")
        rules = net.parse_robots(robot_data.decode("utf-8", "replace")) if status == 200 else {}

        def permitted(url):
            u = urlsplit(url)
            return origin(url) == base and net.rules_allow(rules, unquote(u.path or "/") + ("?" + u.query if u.query else ""))

        if not permitted(homepage):
            raise ValueError("홈페이지 수집 금지")
        status, ctype, body, final = get(homepage, 4 * MAX_BYTES)
        # 다른 호스트로 이동하면 그 호스트의 robots 검증 없이 계속 수집하지 않는다.
        if status != 200 or origin(final) != base or "html" not in ctype.lower():
            raise ValueError("공식 홈페이지 확인 실패")
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(body, "html.parser")
    page = str(soup)
    for svg in soup.select("svg"):
        context = [svg, *list(svg.parents)[:6]]
        labels = " ".join(str(node.get(attr, "")) for node in context for attr in ("class", "id", "aria-label", "data-framer-name"))
        if not re.search(r"logo(?!ut)|brandmark|로고", labels, re.IGNORECASE):
            continue
        anchor = svg.find_parent("a", href=True)
        home_link = False
        if anchor:
            try:
                target = urljoin(final, anchor["href"])
                home_link = origin(target) == base and urlsplit(target).path in ("", "/", urlsplit(final).path)
            except ValueError:
                pass
        if not home_link and svg.find_parent("header") is None:
            continue
        try:
            svg = copy.deepcopy(svg)
            # 같은 문서 안의 SVG 심볼 참조만 펼친다. 외부 참조는 기존 sanitizer가 제거한다.
            expanded = set()
            for _ in range(4):
                changed = False
                for use in list(svg.select('use')):
                    ref = use.get('href') or use.get('xlink:href') or ''
                    target = soup.find(id=ref[1:]) if ref.startswith('#') and ref[1:] not in expanded else None
                    if target is not None and target.name in {'svg','symbol','g','path'}:
                        expanded.add(ref[1:])
                        node = copy.deepcopy(target)
                        if node.name == 'symbol':node.name = 'g'
                        use.replace_with(node)
                        changed = True
                if not changed:break
            # HTML 파서가 소문자로 바꾼 SVG의 대소문자 구분 속성을 복원한다.
            for node in [svg,*svg.find_all(True)]:
                node.name = {"lineargradient":"linearGradient","radialgradient":"radialGradient","clippath":"clipPath"}.get(node.name,node.name)
                for lower,proper in {"viewbox":"viewBox","preserveaspectratio":"preserveAspectRatio","gradientunits":"gradientUnits","gradienttransform":"gradientTransform"}.items():
                    if lower in node.attrs:
                        node.attrs[proper] = node.attrs.pop(lower)
            data = sanitize_svg(str(svg).encode("utf-8"))
            root = ElementTree.fromstring(data)
            if any(node.tag.split("}")[-1] in {"path", "rect", "circle", "ellipse", "polygon", "polyline"} for node in root.iter()):
                return data, final
        except (ValueError, ElementTree.ParseError):
            continue
    parser = LogoHTML()
    parser.feed(page)
    brand_masks = []
    for anchor in soup.select('a[href]'):
        target = urljoin(final,anchor['href'])
        if urlsplit(target).netloc != urlsplit(final).netloc or urlsplit(target).path not in ('','/',urlsplit(final).path):
            continue
        for node in anchor.select('[style]'):
            brand_masks.extend(re.findall(r'(?:-webkit-)?mask-image\s*:\s*url\([\"\']?([^\)\"\']+)',node.get('style','')))
    rejected = set()
    for image in soup.select('img'):
        image_url = image.get('data-src') or image.get('data-lazy-src') or image.get('data-original') or image.get('src','')
        anchor = image.find_parent('a', href=True)
        if anchor:
            target = urljoin(final,anchor['href'])
            if urlsplit(target).netloc != urlsplit(final).netloc:
                rejected.add(image_url)
        context = ' '.join(str(node.get(attr,'')) for node in [image,*list(image.parents)[:5]] for attr in ('class','id','data-framer-name'))
        if re.search(r'partner|client|customer|certification|trustbigcard',context,re.IGNORECASE):
            rejected.add(image_url)
    image_logos = [url for url in parser.logos if url not in rejected and not re.search(r'/(?:work|projects|partners|clients|cases)/',url,re.IGNORECASE)]
    candidates = list(dict.fromkeys(brand_masks + image_logos + parser.icons + ["/apple-touch-icon.png", "/favicon.ico"]))
    for candidate in candidates[:8]:
        try:
            if candidate.startswith("data:image/"):
                if len(candidate)>3*MAX_BYTES:
                    raise ValueError("로고 크기 범위 초과")
                header, encoded = candidate.split(",",1)
                data = base64.b64decode(encoded,validate=True) if header.endswith(";base64") else unquote_to_bytes(encoded)
                if len(data)>MAX_BYTES:
                    raise ValueError("로고 크기 범위 초과")
                if header.startswith("data:image/svg+xml"):
                    return sanitize_svg(data), final
                with Image.open(io.BytesIO(data)) as image:
                    if image.width*image.height>4_000_000 or min(image.size)<16:
                        raise ValueError("로고 크기 범위 초과")
                    image.thumbnail((256,256))
                    output=io.BytesIO();image.convert("RGBA").save(output,format="PNG")
                    return output.getvalue(),final
            url = urljoin(final, candidate)
            if candidate and origin(url, asset=True) != base:
                # 공식 홈페이지가 직접 지정한 로고·아이콘 CDN도 출처 근거로 사용한다.
                return download_declared_logo(url, get)
            if not candidate or not permitted(url):
                continue
            status, ctype, body, target = get(url)
            if status != 200 or origin(target) != base or not logo_media_type(ctype,body):
                continue
            if "svg" in ctype.lower():
                return sanitize_svg(body), target
            with Image.open(io.BytesIO(body)) as image:
                if image.width * image.height > 4_000_000 or min(image.size) < 16:
                    continue
                image.thumbnail((256, 256))
                output = io.BytesIO()
                image.convert("RGBA").save(output, format="PNG")
                return output.getvalue(), target
        except (ValueError, OSError, Image.DecompressionBombError, ElementTree.ParseError):
            continue
    raise ValueError("사용 가능한 로고 없음")


def cache_dir(con):
    return Path(con.execute("PRAGMA database_list").fetchone()[2]).parent / "company_logos"


def read_manifest(directory):
    try:
        value = json.loads((directory / "index.json").read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def reviewed_logos(con):
    """출처·기업 확인을 거친 예외 로고만 기업 기준 정보에서 재사용한다."""
    columns={row[1] for row in con.execute('PRAGMA table_info(companies)')}
    if not {'source','raw','name'}.issubset(columns):return {}
    from app.job_postings import clean_company

    from .application_resolver import public_url
    result={}
    for name,raw in con.execute("SELECT name,raw FROM companies WHERE source='logo_registry'"):
        try:
            proof=json.loads(raw or '{}')
            url=proof.get('logoUrl')
            if not url or not proof.get('logoEvidencePage'):continue
            # 확인한 출처는 채용 플랫폼일 수 있다. 기업 홈페이지 후보의 플랫폼 제외와 분리한다.
            public_url(proof['sourcePage'])
            public_url(proof['logoEvidencePage'])
            origin(url,asset=True)
            result.setdefault(name_key(clean_company(name)),set()).add(url)
        except (ValueError,TypeError,AttributeError,KeyError):continue
    return {name:urls for name,urls in result.items() if len(urls)==1}


def organization_evidence(data, source, field):
    """홈페이지만 있는 보완 결과가 원문의 실제 로고를 가리지 않게 한다."""
    if not isinstance(data, dict):
        return None
    branding = data.get('employerBranding')
    if isinstance(branding, dict) and branding.get(field):
        return branding
    if source == 'demoday' or data.get('@type') == 'JobPosting':
        return data.get('hiringOrganization')
    return None


def logo_company_key(name):
    """영문 병기만 걷고 한국어 지점·계열 표기는 기업 식별에 유지한다."""
    from app.job_postings import LEGAL_NAME
    text = unicodedata.normalize('NFKC', name or '')
    text = LEGAL_NAME.sub(' ', text)
    text = re.sub(r"\([A-Za-z0-9][A-Za-z0-9\s.,&'/-]*\)", '', text)
    return name_key(text)


def posting_logos(con):
    """확인된 수집 출처의 JobPosting.hiringOrganization.logo만 기업명과 대조한다."""
    result = {}
    evidence_rank = {}
    source_identities = {}
    revisions = {}
    from app.job_postings import clean_company
    if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='postings'").fetchone():
        return reviewed_logos(con)
    for source, org, raw in con.execute("SELECT source, org, raw FROM postings WHERE raw IS NOT NULL"):
        try:
            data = json.loads(raw or "{}")
            if source.startswith("alio") and isinstance(data, dict):
                url = data.get("employerLogo", "")
                u = urlsplit(url)
                if (name_key(org) == name_key(data.get("employerName")) and u.hostname in ("alio.go.kr", "www.alio.go.kr")
                        and u.path.startswith("/upload/report/")):
                    origin(url)
                    result.setdefault(name_key(clean_company(org)), set()).add(url)
                continue
            if source == "rallit" and isinstance(data, dict):
                company = {"name": data.get("companyName"), "logo": data.get("companyLogo")}
            else:
                company = organization_evidence(data, source, 'logo')
            if not isinstance(company, dict):
                continue
            name = logo_company_key(org)
            url = company.get("logo")
            if isinstance(url, dict):
                url = url.get("contentUrl") or url.get("url")
            if not name or name != logo_company_key(company.get("name")) or not isinstance(url, str):
                continue
            if urlsplit(url).path.rstrip('/').rsplit('/', 1)[-1].lower() in {'none', 'null', 'undefined', '-'}:
                continue
            origin(url, asset=True)
            key = name_key(clean_company(org))
            result.setdefault(key, set()).add(url)
            evidence = company.get('evidenceUrl') or ''
            host = urlsplit(evidence).hostname if isinstance(evidence, str) else None
            rank = 1 if host in {'www.saramin.co.kr', 'saramin.co.kr', 'www.jobkorea.co.kr', 'www.wanted.co.kr', 'wanted.co.kr', 'www.rallit.com','www.work24.go.kr'} else 0
            identity = company.get('sourceCompanyId')
            if rank and isinstance(identity, str) and identity:
                rank = 2
                source_identities.setdefault(key, {}).setdefault(url, set()).add(identity)
            checked = company.get('checkedAt')
            if isinstance(checked, (int, float)):
                revisions.setdefault(key, {})[url] = max(checked, revisions.get(key, {}).get(url, 0))
            evidence_rank.setdefault(key, {})[url] = max(rank, evidence_rank.get(key, {}).get(url, 0))
        except (ValueError, TypeError, UnicodeError):
            continue
    # 동일 기업의 여러 채용 사이트 로고 URL을 서로 다른 기업으로 보지 않는다.
    # 프로필에 직접 연결된 기업 전용 CDN을 우선하며 같은 출처 내 충돌은 유지한다.
    for name, urls in result.items():
        if len(urls) < 2:
            continue
        ranks = evidence_rank.get(name, {})
        highest = max((ranks.get(url, 0) for url in urls), default=0)
        urls = {url for url in urls if ranks.get(url, 0) == highest}
        result[name] = urls
        if len(urls) == 1:
            continue
        identities = set().union(*(source_identities.get(name, {}).get(url, {None}) for url in urls))
        if len(identities) == 1 and None not in identities:
            checked = revisions.get(name, {})
            newest = max((checked.get(url, 0) for url in urls), default=0)
            fresh = {url for url in urls if checked.get(url, 0) == newest}
            if newest and len(fresh) == 1:
                result[name] = fresh
                continue
        for host in ('clogo.saramin.co.kr', 'webpds.saramin.co.kr', 'imgs.jobkorea.co.kr', 'static.wanted.co.kr', 'board.catch.co.kr'):
            candidates = {url for url in urls if urlsplit(url).hostname == host}
            if candidates:
                if len(candidates) == 1:
                    result[name] = candidates
                break
    result.update(reviewed_logos(con))
    return result


def canonical_homepage(url):
    """루트의 끝 슬래시·문서 앵커 차이는 같은 홈페이지로 취급한다. 요청 호스트는 보존한다."""
    parsed=urlsplit(url)
    return parsed._replace(path='' if parsed.path in ('','/') and not parsed.query else parsed.path,fragment='').geturl()


def homepage_candidates(con):
    """원문이 기업명과 함께 명시한 홈페이지도 다음 공고에서 재사용한다."""
    from app.job_postings import clean_company
    companies = {}
    for name, homepage in con.execute("SELECT name,homepage FROM companies WHERE homepage IS NOT NULL"):
        try:
            url = (homepage or "").strip()
            if not url.startswith(("http://", "https://")):
                url = "https://" + url
            url = url.replace("http://", "https://", 1)
            origin(url)
            companies.setdefault(name_key(clean_company(name)), set()).add(canonical_homepage(url))
        except (ValueError, UnicodeError):
            continue
    if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='postings'").fetchone():
        for source, org, raw in con.execute("SELECT source,org,raw FROM postings WHERE raw IS NOT NULL"):
            try:
                data = json.loads(raw)
                company = organization_evidence(data, source, 'url')
                if not isinstance(company, dict) or logo_company_key(org) != logo_company_key(company.get("name")):
                    continue
                url = company.get("url")
                if not isinstance(url, str):
                    continue
                url = url.replace("http://", "https://", 1)
                origin(url)
                companies.setdefault(name_key(clean_company(org)), set()).add(canonical_homepage(url))
            except (ValueError, TypeError, UnicodeError):
                continue
    columns = {row[1] for row in con.execute("PRAGMA table_info(companies)")}
    if "source" in columns:
        reviewed = {}
        for name, homepage in con.execute("SELECT name,homepage FROM companies WHERE source='logo_registry'"):
            try:
                origin(homepage)
                reviewed.setdefault(name_key(clean_company(name)), set()).add(canonical_homepage(homepage))
            except (ValueError, TypeError):
                continue
        companies.update(reviewed)
    return companies


def homepage_owners(con, companies):
    from .employer_homepages import identities
    identity = identities(con)
    owners = {}
    for name, homepages in companies.items():
        for homepage in homepages:
            owners.setdefault(origin(homepage), set()).add(identity.get(name, name))
    return owners, identity


def alio_ci_url(job_html, get=fetch):
    """공고가 연결한 ALIO 기관 공시에서 공식 CI 파일 주소만 읽는다."""
    match = re.search(r"apbaId=([A-Za-z0-9]+)", job_html)
    if not match:
        raise ValueError("기관 식별자 없음")
    url = f"https://alio.go.kr/item/itemReportTerm.do?apbaId={match[1]}&reportFormRootNo=2060"
    # 해당 공시 페이지도 기존 수집기의 robots 규칙을 따른다.
    if get is fetch and not net.allowed(url):
        raise ValueError("기관 공시 수집 금지")
    status, _, body, final = get(url)
    if status != 200 or origin(final) != "https://alio.go.kr":
        raise ValueError("기관 공시 조회 실패")
    text = body.decode("utf-8", "replace")
    image = re.search(r"getImgPath\('([0-9]{12,20})',\s*'([^']+)'\)", text)
    if not image or any(part in image[2] for part in ("/", "\\", "..")):
        raise ValueError("기관 CI 없음")
    submission, filename = image.groups()
    return f"https://alio.go.kr/upload/report/{submission[:4]}/{submission[4:6]}/{submission[6:8]}/{submission}/{quote(filename)}"


def enrich_employers(con, limit=20, budget=60, clock=time.time, names=None):
    """공식 CI/실제 기업 로고 필드를 제한 배치로 보완한다."""
    stats = {"attempted": 0, "stored": 0, "failed": 0}
    columns = {r[1] for r in con.execute("PRAGMA table_info(postings)")}
    if not {"source_id", "url", "last_seen", "raw", "org"}.issubset(columns):
        return stats
    rows = con.execute("SELECT source,source_id,org,url,raw FROM postings WHERE source LIKE 'alio%' OR source IN ('rallit','demoday') ORDER BY last_seen DESC").fetchall()
    known = posting_logos(con)
    attempted = set()
    started = clock()
    directory = cache_dir(con)
    directory.mkdir(parents=True, exist_ok=True)
    retry_file = directory / "institution-retries.json"
    try:
        retries = json.loads(retry_file.read_text(encoding="utf-8"))
        if not isinstance(retries, dict):
            retries = {}
    except (OSError, ValueError):
        retries = {}
    for source, sid, org, url, raw in rows:
        key = name_key(org)
        if names is not None:
            from app.job_postings import clean_company
            if name_key(clean_company(org)) not in {name_key(clean_company(name)) for name in names}:
                continue
        try:
            existing = json.loads(raw or "{}")
        except ValueError:
            existing = {}
        has_types = source == "rallit" or (isinstance(existing, dict) and "hireTypeNmLst" in existing and "recrutSeNm" in existing)
        retry_key = f"demoday:{sid}" if source=='demoday' else key
        ready = bool(existing.get('originalApplyUrl')) and existing.get('demodayBrandingVersion') == 1 if source=='demoday' else key in known and has_types
        if ready or retry_key in attempted or started - retries.get(retry_key, 0) < 3600:
            continue
        if len(attempted) >= limit or clock() - started >= budget:
            break
        attempted.add(retry_key)
        # 사용자 URL을 받지 않고 수집한 출처 ID로 공식 공고 주소를 다시 구성한다.
        if not str(sid).isdigit():
            continue
        stats["attempted"] += 1
        try:
            if source == "demoday":
                from .posting_metadata import read
                details = read(source,sid,org)
                # 링크를 먼저 수집한 기존 공고도 기업 근거를 다시 보완한다.
                # 네트워크 대기 중 다른 워커가 저장한 필드도 보존한다.
                con.execute('BEGIN IMMEDIATE')
                current = con.execute('SELECT raw FROM postings WHERE source=? AND source_id=?', (source, str(sid))).fetchone()
                try:
                    data = json.loads(current[0] or '{}') if current else {}
                except ValueError:
                    data = {}
                if not isinstance(data, dict):
                    data = {}
                data['hiringOrganization'] = details['hiringOrganization']
                data['demodayBrandingVersion'] = 1
                if details.get('originalApplyUrl'):
                    data['originalApplyUrl'] = details['originalApplyUrl']
                con.execute("UPDATE postings SET raw=? WHERE source=? AND source_id=?",(json.dumps(data,ensure_ascii=False),source,str(sid)))
                con.commit()
                stats['stored'] += 1
                if not data.get('originalApplyUrl'):
                    retries[retry_key] = started
                continue
            if source == "rallit":
                from .posting_metadata import read
                details = read(source, sid, org)
                if not details.get("companyLogo"):
                    raise ValueError("실제 기업 로고 필드 없음")
                data = dict(existing) if isinstance(existing, dict) else {}
                data.update({key: details[key] for key in ("companyName", "companyLogo", "jobLevels") if key in details})
                con.execute("UPDATE postings SET raw=? WHERE source=? AND source_id=?", (json.dumps(data, ensure_ascii=False), source, str(sid)))
                con.commit()
                stats["stored"] += 1
                continue
            job = net.get(f"https://job.alio.go.kr/recruitview.do?idx={sid}")
            job.raise_for_status()
            from .posting_metadata import alio_fields
            fields = alio_fields(job.text, org)
            data = dict(existing) if isinstance(existing, dict) else {}
            data.update(fields)
            try:
                logo = next(iter(known[key])) if key in known and len(known[key]) == 1 else alio_ci_url(job.text)
            except (ValueError, OSError, http.client.HTTPException, httpx.HTTPError, net.Disallowed):
                # 로고 실패와 독립적으로 실제 표에서 확인한 채용형태는 보존한다.
                con.execute("UPDATE postings SET raw=? WHERE source=? AND source_id=?", (json.dumps(data, ensure_ascii=False), source, str(sid)))
                con.commit()
                raise
            data.update(employerLogo=logo, employerName=org)
            con.execute("UPDATE postings SET raw=? WHERE source=? AND source_id=?", (json.dumps(data, ensure_ascii=False), source, str(sid)))
            con.commit()
            stats["stored"] += 1
        except (ValueError, OSError, http.client.HTTPException, httpx.HTTPError, net.Disallowed):
            # 원문·접속 정보는 로그에 남기지 않고 홈페이지/기존 자산 대체 경로를 유지한다.
            stats["failed"] += 1
            retries[retry_key] = started
    temp = retry_file.with_suffix(".tmp")
    temp.write_text(json.dumps({k: v for k, v in retries.items() if started - v < 3600}), encoding="utf-8")
    temp.replace(retry_file)
    return stats


def enrich_branding(con, *, limit=20, budget=15, clock=time.time, names=None, read=None):
    """공고 목록의 실제 원본에서 기업명 대조 후 로고 근거를 저장한다."""
    from app.job_postings import clean_company

    from .posting_metadata import branding
    stats = {"attempted":0,"stored":0,"failed":0}
    columns = {row[1] for row in con.execute('PRAGMA table_info(postings)')}
    if not {'id','source','org','url','raw','last_seen'}.issubset(columns):
        return stats
    directory=cache_dir(con)
    directory.mkdir(parents=True,exist_ok=True)
    path=directory/'original-branding-retries.json'
    try:
        retries=json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(retries,dict):retries={}
    except (OSError,ValueError):
        retries={}
    manifest=read_manifest(directory)
    known=posting_logos(con)
    selected={name_key(clean_company(name)) for name in names} if names is not None else None
    started=clock()
    visited=set()
    rows=con.execute("SELECT id,source,org,url FROM postings WHERE url IS NOT NULL AND url<>'' AND source NOT LIKE 'alio%' AND source<>'rallit' ORDER BY last_seen DESC").fetchall()
    rows=sorted(rows,key=lambda row:retries.get(str(row[0]),{}).get('checked',0))
    available=[{'companyName':org} for org in dict.fromkeys(row[2] for row in rows) if org]
    attach(con,available)
    reusable={name_key(clean_company(item['companyName'])) for item in available if item.get('logoUrl')}
    for rid,source,org,url in rows:
        key=name_key(clean_company(org))
        if not key or key in visited or selected is not None and key not in selected:
            continue
        if key in reusable or len(known.get(key,set()))==1 and not manifest.get(key,{}).get('failed'):
            continue
        old=retries.get(str(rid),{})
        if old.get('version')==BRANDING_DISCOVERY_VERSION and old.get('url')==url and started<old.get('nextCheck',0):
            continue
        parsed = urlsplit(url)
        provider = parsed.hostname or source
        if provider == 'www.work24.go.kr':
            provider += ':' + ','.join(parse_qs(parsed.query).get('infoTypeCd', []))
        company_retry_key = 'company:' + key + ':' + provider
        previous = retries.get(company_retry_key, {})
        recent = previous.get('version') == BRANDING_DISCOVERY_VERSION and started < previous.get('nextCheck', 0)
        if recent and previous.get('attempts', 0) >= 2:
            # 같은 제공처의 공고 수십 건이 나머지 기업의 첫 조회를 막지 않게 한다.
            # 다른 제공처는 별도 키로 계속 시도하고 한 시간 뒤 다시 확인한다.
            continue
        if stats['attempted']>=limit or clock()-started>=budget:
            break
        visited.add(key)
        stats['attempted']+=1
        try:
            result=branding(url,org,read=read)
            result['checkedAt'] = clock()
            # 네트워크가 끝난 뒤 최신 raw를 읽어 다른 보완 필드를 보존한다.
            con.execute('BEGIN IMMEDIATE')
            current=con.execute('SELECT raw FROM postings WHERE id=?',(rid,)).fetchone()
            try:data=json.loads(current[0] or '{}') if current else {}
            except ValueError:data={}
            if not isinstance(data,dict):data={}
            data['employerBranding']=result
            con.execute('UPDATE postings SET raw=? WHERE id=?',(json.dumps(data,ensure_ascii=False),rid))
            con.commit()
            stats['stored']+=1
            retries[str(rid)]={'version':BRANDING_DISCOVERY_VERSION,'checked':started,'nextCheck':started+30*86400,'url':url}
        except (ValueError,OSError,http.client.HTTPException,httpx.HTTPError,net.Disallowed):
            if con.in_transaction:con.rollback()
            stats['failed']+=1
            retries[str(rid)]={'version':BRANDING_DISCOVERY_VERSION,'checked':started,'nextCheck':started+3600,'url':url}
        retries[company_retry_key] = {'version': BRANDING_DISCOVERY_VERSION, 'checked': started,
                                      'nextCheck': started + 3600,
                                      'attempts': (previous.get('attempts', 0) if recent else 0) + 1}
    temp=path.with_suffix('.tmp')
    temp.write_text(json.dumps(retries,ensure_ascii=False),encoding='utf-8')
    temp.replace(path)
    return stats


def logo_media_type(ctype, body):
    """일부 기업 CDN의 잘못된 MIME도 실제 이미지 시그니처가 있을 때만 허용한다."""
    media=ctype.lower().split(';',1)[0].strip()
    if media.startswith('image/') or media=='application/octet-stream':
        return True
    return media in {'multipart/form-data','binary/octet-stream'} and (
        body.startswith((b'\x89PNG\r\n\x1a\n',b'\xff\xd8\xff',b'GIF87a',b'GIF89a'))
        or body.startswith(b'RIFF') and body[8:12]==b'WEBP'
    )


def download_declared_logo(url, get=fetch):
    """공고가 명시한 로고는 해당 이미지 호스트의 robots 허용 여부를 확인해 받는다."""
    base = origin(url, asset=True)
    status, _, body, target = get(robots_url(url), 65536)
    if origin(target, asset=True) != base or status >= 500 or status == 429:
        raise ValueError("로고 수집 허용 확인 실패")
    # 기존 collector.net과 같은 RFC 9309 규칙: robots의 4xx는 파일 이용 불가다.
    # 이미지 자체는 반드시 공개 200 응답이어야 하며 인증·접근 제한을 우회하지 않는다.
    rules = net.parse_robots(body.decode("utf-8", "replace")) if status == 200 else {}
    u = urlsplit(url)
    if not net.rules_allow(rules, unquote(u.path or "/") + ("?" + u.query if u.query else "")):
        raise ValueError("로고 수집 금지")
    status, ctype, body, target = get(url)
    if status != 200 or origin(target, asset=True) != base or not logo_media_type(ctype,body):
        raise ValueError("로고 이미지 없음")
    if "svg" in ctype.lower():
        return sanitize_svg(body), target
    with Image.open(io.BytesIO(body)) as image:
        if image.width * image.height > 4_000_000 or min(image.size) < 16:
            raise ValueError("로고 크기 범위 초과")
        image.thumbnail((256, 256))
        output = io.BytesIO()
        image.convert("RGBA").save(output, format="PNG")
        return output.getvalue(), target


@contextmanager
def cache_lock(directory):
    """자동·수동 실행의 동시 갱신을 막는다. 프로세스 종료 시 OS가 잠금을 회수한다."""
    with (directory / "cache.lock").open("a+b") as lock:
        lock.seek(0, 2)
        if lock.tell() == 0:
            lock.write(b"0")
            lock.flush()
        lock.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            yield
        finally:
            lock.seek(0)
            if os.name == "nt":
                msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def run(con, *, get=fetch, limit=20, budget=60, clock=time.time, names=None):
    directory = cache_dir(con)
    directory.mkdir(parents=True, exist_ok=True)
    with cache_lock(directory):
        evidence = None
        homepages = None
        branding = None
        # 원문/기업정보가 실패하더라도 이미 확보한 주소의 이미지 처리는 수행한다.
        # 각 단계가 전체 예산을 독점하지 않도록 나눠 반복 작업자가 다음 배치로 진행한다.
        stage_budget = max(1, budget / 4)
        if get is fetch:
            try:
                evidence = enrich_employers(con, limit=limit, budget=stage_budget, clock=clock, names=names)
            except (ValueError, OSError, http.client.HTTPException, httpx.HTTPError, net.Disallowed):
                evidence = {"attempted": 0, "stored": 0, "failed": 1}
            try:
                branding = enrich_branding(con, limit=limit, budget=stage_budget, clock=clock, names=names)
            except (ValueError, OSError, http.client.HTTPException, httpx.HTTPError, net.Disallowed):
                branding = {"attempted":0,"stored":0,"failed":1}
            from .employer_homepages import discover
            try:
                homepages = discover(con, names=names, limit=limit, budget=stage_budget, clock=clock)
            except (ValueError, OSError, http.client.HTTPException, httpx.HTTPError, net.Disallowed):
                homepages = {"attempted": 0, "stored": 0, "deferred": 1}
        result = _run(con, directory, get, limit, stage_budget if get is fetch else budget, clock, names=names)
        if evidence is not None:
            result["sourceEvidence"] = evidence
            if evidence["stored"] and not result["attempted"]:
                (directory / "index.json").touch()
        if branding is not None:
            result["originalBranding"] = branding
        if homepages is not None:
            result["homepageDiscovery"] = homepages
        return result


def _run(con, directory, get, limit, budget, clock, names=None):
    manifest = read_manifest(directory)
    declared = posting_logos(con)
    robots = {}
    original_get = get
    def cached_get(url, size=MAX_BYTES):
        if url.endswith("/robots.txt"):
            if url not in robots:
                robots[url] = original_get(url, size)
            return robots[url]
        return original_get(url, size)
    get = cached_get
    companies = homepage_candidates(con)
    started = clock()
    owners, identities = homepage_owners(con, companies)
    selected = {name_key(name) for name in names} if names is not None else None
    verified_assets = reviewed_logos(con)
    reviewed = {name_key(row[0]) for row in con.execute("SELECT name FROM companies WHERE source='logo_registry'")} if 'source' in {r[1] for r in con.execute('PRAGMA table_info(companies)')} else set()
    result = {"attempted": 0, "stored": 0, "failed": 0, "ambiguous": 0}
    for name in sorted(companies.keys() | declared.keys(), key=lambda key: (bool(manifest.get(key, {}).get("hash")), manifest.get(key, {}).get("checked", 0), key)):
        if selected is not None and name not in selected:
            continue
        homepages = companies.get(name, set())
        direct = declared.get(name, set())
        failed_direct = manifest.get(name, {}).get("failed") and manifest.get(name, {}).get("kind") == "posting" and manifest.get(name, {}).get('version') in (None, LOGO_DISCOVERY_VERSION)
        if name in verified_assets:
            identity = next(iter(verified_assets[name]))
            kind = "posting"
        elif (name in reviewed or failed_direct) and len(homepages)==1 and owners[origin(next(iter(homepages)))] == {identities.get(name,name)}:
            identity = next(iter(homepages))
            kind = "homepage"
        elif name and len(direct) == 1:
            identity = next(iter(direct))
            kind = "posting"
        elif name and len(homepages) == 1 and owners[origin(next(iter(homepages)))] == {identities.get(name, name)}:
            identity = next(iter(homepages))
            kind = "homepage"
        else:
            result["ambiguous"] += 1
            continue
        old = manifest.get(name, {})
        failures = {url: checked for url, checked in old.get('failures', {}).items()
                    if isinstance(checked, (int, float)) and started - checked < 3600} if old.get('version') == LOGO_DISCOVERY_VERSION and isinstance(old.get('failures'), dict) else {}
        if identity in failures and old.get('version') == LOGO_DISCOVERY_VERSION:
            continue
        ttl = 30 * 86400 if old.get("hash") and not old.get("failed") else 3600
        cached_file_exists = not old.get("hash") or (directory / f"{old['hash']}.{old.get('ext', 'png')}").is_file()
        if cached_file_exists and old.get("identity", old.get("homepage")) == identity and started - old.get("checked", 0) < ttl and (old.get("version")==LOGO_DISCOVERY_VERSION or kind=="posting" and not old.get("failed")):
            continue
        if result["attempted"] >= limit or clock() - started >= budget:
            break
        result["attempted"] += 1
        record = {"version":LOGO_DISCOVERY_VERSION, "identity": identity, "kind": kind, "homepage": identity if kind == "homepage" else None, "checked": started}
        if failures:
            record['failures'] = failures
        try:
            if kind == "posting":
                data, source = download_declared_logo(identity, get)
            else:
                from .employer_homepages import labels_for
                data, source = discover(identity,get,names=labels_for(con,name),request=fetch_once if original_get is fetch else None)
            key = hashlib.sha256(data).hexdigest()
            ext = "png" if data.startswith(b"\x89PNG") else "svg"
            path = directory / f"{key}.{ext}"
            temp = directory / f"{key}.tmp"
            temp.write_bytes(data)
            temp.replace(path)
            record.update(hash=key, source=source, ext=ext)
            failures.pop(identity, None)
            result["stored"] += 1
        except (ValueError, OSError, http.client.HTTPException, Image.DecompressionBombError, ElementTree.ParseError):
            # URL·예외 전문·HTML은 로그에 남기지 않는다. 실패는 다음 실행의 재시도 대상이다.
            result["failed"] += 1
            record["failed"] = True
            failures[identity] = started
            record['failures'] = failures
            if old.get("identity", old.get("homepage")) == identity and old.get("hash"):
                record.update(hash=old["hash"], source=old.get("source"), ext=old.get("ext", "png"))
        manifest[name] = record
    if result["attempted"] or not (directory / "index.json").exists():
        temp = directory / "index.tmp"
        temp.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
        temp.replace(directory / "index.json")
    return result


def attach(con, items):
    """현재 기업 DB의 단일 홈페이지와 일치하는 저장 로고만 공고에 연결한다."""
    if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='companies'").fetchone():
        return
    directory = cache_dir(con)
    manifest = read_manifest(directory)
    declared = posting_logos(con)
    homes = homepage_candidates(con)
    owners, identities = homepage_owners(con, homes)
    for item in items:
        name = name_key(item["companyName"])
        entry = manifest.get(name, {})
        key = entry.get("hash", "")
        expected = canonical_homepage(entry["homepage"]) if isinstance(entry.get("homepage"),str) else None
        verified = declared.get(name) == {entry.get("identity")} if entry.get("kind") == "posting" else (
            homes.get(name) == {expected} and owners.get(origin(entry["homepage"])) == {identities.get(name, name)}
        )
        ext = entry.get("ext", "png")
        if verified and ext in ("png", "svg") and re.fullmatch(r"[0-9a-f]{64}", key) and (directory / f"{key}.{ext}").is_file():
            item["logoUrl"] = f"/api/v1/company-logos/{key}.{ext}"


def export_static(con, web_directory):
    """확보된 로고를 웹 초기 정적 자산으로 내보낸다. 외부 수집은 수행하지 않는다."""
    web = Path(web_directory).resolve()
    directory = cache_dir(con)
    manifest = read_manifest(directory)
    items = [{"companyName": name} for name in manifest]
    attach(con, items)
    output = web / "public" / "companies" / "collected"
    index = web / "src" / "features" / "job-posting" / "data" / "source-company-logos.json"
    output.mkdir(parents=True, exist_ok=True)
    index.parent.mkdir(parents=True, exist_ok=True)
    try:
        existing = json.loads(index.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        existing = []
    entries = {entry["name"]: entry for entry in existing}
    for item in items:
        if not item.get("logoUrl"):
            continue
        name = item["companyName"]
        key = manifest[name]["hash"]
        ext = manifest[name].get("ext", "png")
        source = directory / f"{key}.{ext}"
        data = source.read_bytes()
        if hashlib.sha256(data).hexdigest() != key:
            continue
        if ext == 'svg':
            data = b'\n'.join(line.rstrip() for line in data.split(b'\n'))
            key = hashlib.sha256(data).hexdigest()
        (output / f"{key}.{ext}").write_bytes(data)
        entries[name] = {"name": name, "src": f"/companies/collected/{key}.{ext}", "sourceUrl": manifest[name]["source"]}
    index.write_text(json.dumps(list(entries.values()), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    display = [{"name": entry["name"], "src": entry["src"]} for entry in entries.values()]
    index.with_name('source-company-logo-assets.json').write_text(json.dumps(display, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return len(entries)


class LogoWorker:
    """요청 처리와 분리한 단일 반복 작업자. 수집기와는 기존 파일 잠금으로 조정한다."""

    def __init__(self, connect=db.connect, collect=run, interval=60):
        self.connect = connect
        self.collect = collect
        self.interval = interval
        self.stopping = threading.Event()
        self.wakeup = threading.Event()
        self.priority = set()
        self.priority_lock = threading.Lock()
        self.requested = {}
        self.thread = threading.Thread(target=self._work, name="company-logo-refresh", daemon=True)
        self.thread.start()

    def request(self, names):
        now = time.monotonic()
        with self.priority_lock:
            self.requested = {name:checked for name,checked in self.requested.items() if now-checked < 60}
            incoming = [name for name in list(names)[:24] if isinstance(name,str) and name and name not in self.requested]
            self.priority.update(incoming)
            self.requested.update({name:now for name in incoming})
        if incoming:
            self.wakeup.set()

    def _work(self):
        while not self.stopping.is_set():
            progressed = False
            with self.priority_lock:
                names, self.priority = self.priority, set()
            # 신규 공고의 작업은 화면 요청·고정 전체 목록과 독립적으로 재시작 후에도 복구한다.
            try:
                from . import logo_queue
                with closing(self.connect()) as con:
                    queued = logo_queue.process(con, collect=self.collect)
                    progressed = bool(queued['queued'])
            except Exception as exc:  # noqa: BLE001 - 큐 오류가 기존 보완을 중단하지 않는다.
                print(f"[company-logo-queue] {type(exc).__name__}", flush=True)
            # 화면 우선 처리 중에도 미방문 기업의 전체 보완 배치를 굶기지 않는다.
            phases = [names, None] if names else [None]
            for selected in phases:
                if self.stopping.is_set():
                    break
                try:
                    with closing(self.connect()) as con:
                        options = {"names": selected} if selected else {}
                        result = self.collect(con, limit=20, budget=15 if names else 30, **options)
                        if isinstance(result, dict):
                            reports = [result, *(value for value in result.values() if isinstance(value, dict))]
                            progressed = progressed or bool(result.get('backfillRemaining')) or any(report.get('attempted', 0) > 0 for report in reports)
                except Exception as exc:  # noqa: BLE001 - 배치 실패와 무관하게 다음 단계로 진행
                    print(f"[company-logo-refresh] {type(exc).__name__}", flush=True)
            # 초기 누락 목록은 계속 처리하고, 할 일이 없을 때만 정규 간격으로 쉰다.
            # 호스트별 요청 간격과 실패 재시도 TTL은 각 수집 경로에서 유지한다.
            self.wakeup.wait(min(self.interval, 1) if progressed else self.interval)
            self.wakeup.clear()

    def close(self):
        self.stopping.set()
        self.wakeup.set()
        self.thread.join(timeout=1)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="공식 홈페이지 기업 로고 확보")
    parser.add_argument("--limit", type=int, default=20)
    parser.add_argument("--budget", type=int, default=60)
    parser.add_argument("--export-web", help="확보 로고를 내보낼 apps/web 경로")
    args = parser.parse_args()
    if args.limit < 1 or args.budget < 1:
        parser.error("limit과 budget은 양수여야 합니다")
    with db.connect() as connection:
        print(run(connection, limit=args.limit, budget=args.budget))
        if args.export_web:
            print("exported=", export_static(connection, args.export_web))
