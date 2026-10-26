"""v3.3 후처리에 인용 제어 문자 정리와 규칙 보정 세 가지를 더한 v3.4 후처리 (EXP-0018).

C + v3.3의 검수 정답 120건 오류 분석에서 나온 규칙성 오류:
- 학생 모델이 근거 인용문의 줄바꿈 자리에 U+0001·U+000B를 쓴다(줄바꿈 토큰 금지, TS-0005). 인용 위치 확인이 실패해
  원문에 있는 사실이 unknown으로 강등된다. 위치를 확인하기 전에 제어 문자를 줄바꿈으로 바꾼다.
- 경력 구분 "무관"을 경력과 상관없는 문장(병역·연령·학력·자격증)을 근거로 낸다.
- "원티드에서 지원하기" 같은 안내 문구나 이미지의 "공고 URL" 줄을 지원 주소로 낸다.
- 마감 원문에 "까지", "마감" 같은 꼬리말을 붙인다.
모델 입력·프롬프트는 v3.2와 같으므로 PROMPT_VERSION도 같다. 저장된 원출력에 relabel.py로 다시 적용할 수 있다.
"""
import json
import re

import extract_v33
from extract_v3 import MODEL_SCHEMA, SCHEMA_VERSION, known_ratio  # noqa: F401 -- run_teacher가 같은 이름으로 쓴다
from extract_v32 import PROMPT, PROMPT_VERSION, build_messages, prepare  # noqa: F401

POSTPROCESS_VERSION = "v3.4"
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
CAREER_WORDS = ("경력", "신입", "경험")
URL_LIKE = re.compile(r"(https?://|www\.|[A-Za-z0-9-]+\.[A-Za-z]{2,})")
POSTING_URL_LINE = ("공고 URL", "공고URL", "공고 주소", "공고 url")
END_TAIL = re.compile(r"\s*(?:까지|마감)\s*(?:\([^)]*\))?\s*(?:한국\s*시간\s*기준)?\s*$")


def _clean_quotes(raw_text, stats):
    """원출력 JSON의 인용문에서 제어 문자를 줄바꿈으로 바꾼다. JSON이 아니면 그대로 둔다(뒤 단계가 실패로 처리)."""
    try:
        raw = json.loads(raw_text)
    except (TypeError, ValueError):
        return raw_text
    for ev in raw.get("evidence") or []:
        quote = ev.get("quote")
        if isinstance(quote, str) and CONTROL.search(quote):
            ev["quote"] = CONTROL.sub("\n", quote)
            stats["quote_control_fixed"] += 1
    return json.dumps(raw, ensure_ascii=False)


def _quotes(label, fact):
    by_id = {e["id"]: e for e in label.get("evidence") or []}
    return [by_id[i].get("quote") or "" for i in fact.get("evidence_ids") or [] if i in by_id]


def _drop(fact):
    fact.update(value=None, state="not_stated", evidence_ids=[])


def postprocess(raw_text, item):
    stats = {"quote_control_fixed": 0}
    label, base = extract_v33.postprocess(_clean_quotes(raw_text, stats), item)
    stats = {**base, **stats, "career_any_dropped": 0, "apply_url_dropped": 0, "end_tail_stripped": 0}
    for job in label.get("jobs") or []:
        career = job.get("career_level") or {}
        if career.get("state") == "known" and str(career.get("value")).strip() == "무관":
            if not any(w in q for q in _quotes(label, career) for w in CAREER_WORDS):
                _drop(career)
                stats["career_any_dropped"] += 1
    url = label.get("application_url") or {}
    if url.get("state") == "known":
        quotes = _quotes(label, url)
        posting_line = quotes and all(any(k in q for k in POSTING_URL_LINE) for q in quotes)
        if not URL_LIKE.search(str(url.get("value") or "")) or posting_line:
            _drop(url)
            stats["apply_url_dropped"] = 1
    end = (label.get("end") or {}).get("raw") or {}
    if end.get("state") == "known" and isinstance(end.get("value"), str):
        trimmed = END_TAIL.sub("", end["value"]).strip()
        if trimmed and trimmed != end["value"] and re.search(r"\d", trimmed):
            end["value"] = trimmed
            stats["end_tail_stripped"] = 1
    return label, stats
