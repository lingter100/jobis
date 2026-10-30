"""저장 원문의 형식과 확인된 raw 필드만 읽는다. 추론·크롤링·저장 부작용은 없다."""

import json
import re
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup

LABELS = {
    "occupation": "모집 직종", "headcount": "모집 인원", "career": "경력", "education": "학력",
    "employment": "고용형태", "location": "근무 예정지", "salary": "임금조건", "rank": "채용 직급",
    "preferred": "우대조건", "workSchedule": "근무 형태", "workHours": "근무 시간",
    "insurance": "사회보험", "severance": "퇴직금 지급 방법", "subway": "인근 전철역",
    "duties": "담당업무", "benefits": "복리후생",
}
MAPPINGS = {
    "group:kakao": {"employment": "employeeTypeName", "location": "locationName", "workSchedule": "workTypeName"},
    "group:lg": {"career": "careerTypeName", "location": "workLocationName", "occupation": "jobGroupName"},
    "schema.org/JobPosting": {
        "career": "experienceRequirements", "education": "educationRequirements",
        "employment": "employmentType", "location": "jobLocation.address.addressLocality",
    },
}
DECORATIVE = re.compile(r"(?:logo|icon|tracking|pixel|spacer|blank\.|1x1|badge)", re.IGNORECASE)


class DocumentError(ValueError):
    pass


def normalize(text):
    return re.sub(r"\s+", " ", text).strip()


def raw_object(raw_text):
    if not isinstance(raw_text, str) or len(raw_text) > 500_000:
        raise DocumentError("raw는 500,000자 이내의 JSON 객체여야 합니다.")
    try:
        raw = json.loads(raw_text)
    except (ValueError, RecursionError) as exc:
        raise DocumentError("DB raw JSON을 읽을 수 없습니다.") from exc
    if not isinstance(raw, dict):
        raise DocumentError("raw는 JSON 객체여야 합니다.")
    return raw


def field_value(raw, path):
    value = raw
    for key in path.split("."):
        if not isinstance(value, dict):
            return None
        value = value.get(key)
    if isinstance(value, list) and all(isinstance(item, str) for item in value):
        value = ", ".join(value)
    if not isinstance(value, str) or value.strip() in {"", "-", "미기재", "정보없음"}:
        return None
    return normalize(BeautifulSoup(value, "html.parser").get_text(" ", strip=True))


def adapter_for(source, raw):
    if (source == "group:kakao" and raw.get("freeTextFlag") is not True) or source == "group:lg":
        adapter = source
    elif raw.get("@type") == "JobPosting":
        adapter = "schema.org/JobPosting"
    else:
        return None
    return adapter if any(field_value(raw, path) for path in MAPPINGS[adapter].values()) else None


def effective_html(html, raw):
    if html.strip():
        return html
    for key in ("contents", "introduction", "description"):
        value = raw.get(key)
        if isinstance(value, str) and value.strip() not in {"", "-"}:
            return value
    return ""


def inspect_input(html, raw, source, source_url):
    body = effective_html(html, raw)
    if len(body) > 120_000:
        raise DocumentError("HTML 원문은 120,000자 이내여야 합니다.")
    soup = BeautifulSoup(body, "html.parser")
    for tag in soup(["script", "style", "iframe", "noscript", "svg", "template"]):
        tag.decompose()
    text = normalize(soup.get_text(" ", strip=True))
    images = []
    for tag in soup.find_all("img"):
        value = tag.get("src") or tag.get("data-src")
        if not value:
            continue
        try:
            url = urljoin(source_url, value)
            parsed = urlparse(url)
        except ValueError:
            continue
        if parsed.scheme not in {"http", "https"} or not parsed.hostname or DECORATIVE.search(parsed.path):
            continue
        sizes = [int(tag[key]) for key in ("width", "height") if str(tag.get(key, "")).isdigit()]
        if sizes and min(sizes) < 100:
            continue
        if url not in images:
            images.append(url)
    adapter = adapter_for(source, raw)
    if images and len(text) <= 200:
        return {"type": "image", "images": images, "adapter": adapter}
    if adapter:
        return {"type": "structured", "images": images, "adapter": adapter}
    if not text:
        raise DocumentError("읽을 수 있는 공고 내용이 없습니다.")
    # 모델 입력을 만들거나 문단을 자르지 않으므로 모델의 토큰·문단 제한을 적용하지 않는다.
    return {"type": "html", "images": images, "adapter": None}
