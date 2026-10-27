"""v3.4 후처리 앞에 관대한 인용 대조를 더한 v3.5 후처리 (EXP-0021).

학생 모델은 근거 인용을 원문과 조금 다르게 옮긴다. 줄바꿈을 빼고 붙여 쓰거나("응시자격○ …"), 구획 제목과 떨어진 줄을
이어 붙이거나("전형 절차 및 안내 사항 - 고용형태: 정규직"), 줄바꿈을 `\n` 두 글자로 쓴다. 이런 인용은 위치 확인에 실패해
원문에 있는 사실도 unknown으로 강등된다. 위치를 못 찾은 인용만 원문의 실제 구간 문자열로 바꿔 끼운다. 원문은 바꾸지 않는다.
"""
import json
import re

import extract_v34
from extract_v3 import MODEL_SCHEMA, SCHEMA_VERSION, known_ratio, locate  # noqa: F401 -- run_teacher가 같은 이름으로 쓴다
from extract_v32 import PROMPT, PROMPT_VERSION, build_messages, prepare  # noqa: F401

POSTPROCESS_VERSION = "v3.5"
MIN_PIECE = 8  # 조각 대조에 쓰는 최소 글자 수(공백 제외). 짧은 조각은 여러 곳에 우연히 맞는다
PIECE_SPLIT = re.compile(r"\n| - ")


def _compact(text):
    """공백을 모두 뺀 문자열과 각 글자의 원래 위치."""
    chars, index = [], []
    for i, ch in enumerate(text):
        if not ch.isspace():
            chars.append(ch)
            index.append(i)
    return "".join(chars), index


def _unique_span(piece, compact, index):
    key = re.sub(r"\s+", "", piece)
    if not key:
        return None
    first = compact.find(key)
    if first < 0 or compact.find(key, first + 1) >= 0:
        return None
    return index[first], index[first + len(key) - 1] + 1


def _repair(quote, text, compact, index):
    """원문 구간 (start, end) 또는 None. 1) 글자 그대로의 \n 2) 공백 무시 전체 대조 3) 가장 긴 유일 조각."""
    quote = quote.replace("\n", "\n")
    span = locate(quote, text) or _unique_span(quote, compact, index)
    if span:
        return span
    pieces = [p for p in PIECE_SPLIT.split(quote) if len(re.sub(r"\s+", "", p)) >= MIN_PIECE]
    for piece in sorted(pieces, key=lambda p: -len(p)):
        span = _unique_span(piece, compact, index)
        if span:
            return span
    return None


def _repair_quotes(raw_text, item, stats):
    try:
        raw = json.loads(raw_text)
    except (TypeError, ValueError):
        return raw_text
    text = prepare(item).get("text") or ""
    if not text:
        return raw_text
    compact, index = _compact(text)
    for ev in raw.get("evidence") or []:
        quote = ev.get("quote")
        if not isinstance(quote, str) or not quote.strip():
            continue
        quote = extract_v34.CONTROL.sub("\n", quote)
        if locate(quote, text):
            continue
        span = _repair(quote, text, compact, index)
        if span:
            ev["quote"] = text[span[0]:span[1]]
            stats["quote_repaired"] += 1
    return json.dumps(raw, ensure_ascii=False)


def postprocess(raw_text, item):
    stats = {"quote_repaired": 0}
    label, base = extract_v34.postprocess(_repair_quotes(raw_text, item, stats), item)
    return label, {**base, **stats}
