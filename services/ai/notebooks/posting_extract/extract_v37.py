"""v3.5 후처리에 고용24 "채용공고 등록일시"를 접수 시작에서 빼는 규칙을 더한 v3.7 후처리 (EXP-0153).

EXP-0150·0151의 지어낸 값은 모두 시작일·마감일에서 나왔고, 여러 모델이 같이 지어낸 시작일은 고용24 본문 표의
"채용공고 등록일시 2026.10.13 16:25:37" 값을 접수 시작으로 옮긴 것이었다. 지침상 등록일은 접수 시작이 아니다.
v3.3은 [목록 정보]의 "게시일" 줄만 거르므로, 시작일 값이 원문 "채용공고 등록일시" 바로 뒤 값과 같으면 not_stated로 바꾼다.
모델 입력·프롬프트는 v3.5와 같으므로 PROMPT_VERSION도 같다. 저장된 원출력에 relabel.py로 다시 적용할 수 있다.
"""

import re

import extract_v35
from extract_v3 import MODEL_SCHEMA, SCHEMA_VERSION, known_ratio, locate  # noqa: F401 -- run_teacher가 같은 이름으로 쓴다
from extract_v32 import PROMPT, PROMPT_VERSION, build_messages, prepare  # noqa: F401

POSTPROCESS_VERSION = "v3.7"
REGISTERED = "채용공고등록일시"
NEAR = 3  # 칸 이름과 값 사이에 올 수 있는 구분 기호(":" 등) 글자 수


def _compact(text):
    return re.sub(r"\s+", "", text)


def _is_registered(value, text):
    """공백을 뺀 value가 원문의 "채용공고 등록일시" 바로 뒤에서 시작하는가."""
    key, compact = _compact(value), _compact(text)
    if not key:
        return False
    i = compact.find(REGISTERED)
    while i >= 0:
        j = i + len(REGISTERED)
        if 0 <= compact[j : j + NEAR + len(key)].find(key) <= NEAR:
            return True
        i = compact.find(REGISTERED, j)
    return False


def postprocess(raw_text, item):
    label, stats = extract_v35.postprocess(raw_text, item)
    stats["registered_start_dropped"] = 0
    start = (label.get("start") or {}).get("raw") or {}
    value = start.get("value") if start.get("state") == "known" else None
    if isinstance(value, str) and _is_registered(value, prepare(item).get("text") or ""):
        start.update(value=None, state="not_stated", evidence_ids=[])
        stats["registered_start_dropped"] = 1
    return label, stats
