"""v3.2 입력·프롬프트에 후처리 규칙 두 가지를 더한 v3.3 후처리 (EXP-0013).

EXP-0009 C(4B v3.2)의 검수 정답 v2 오류 분석에서 32B와 학생이 같이 틀린 규칙성 오류:
- 제목 앞의 사이트 분류 태그("[채용]" 등)를 제목에 넣는다. 지침은 대괄호 장식을 뺀다. 제목 오류 11건 중 6건.
- [목록 정보]의 "게시일" 줄을 접수 시작 근거로 쓴다. 지침·프롬프트 모두 게시일은 접수 시작이 아니다.
모델 입력·프롬프트는 v3.2와 같으므로 PROMPT_VERSION도 같다. 저장된 원출력에 relabel.py로 다시 적용할 수 있다.
"""
import re

import extract_v32
from extract_v3 import MODEL_SCHEMA, SCHEMA_VERSION, known_ratio  # noqa: F401 -- run_teacher가 같은 이름으로 쓴다
from extract_v32 import PROMPT, PROMPT_VERSION, build_messages, prepare  # noqa: F401

POSTPROCESS_VERSION = "v3.3"
# 공고 내용이 아니라 사이트가 붙이는 분류 태그. 회사명·부서명 대괄호는 남긴다.
TAG = re.compile(r"^\s*(?:[\[【<]\s*(?:채용|모집|채용공고|공고|신입|경력|신입/경력|신입·경력|정규직|계약직|인턴|"
                 r"체험형 인턴|채용연계형 인턴|급구|마감임박|상시|상시채용|수시|수시채용|NEW|HOT)\s*[\]】>]\s*)+")


def _header_line_span(text, key):
    if not text.startswith("[목록 정보]"):
        return None
    i = text.find(f"\n{key}: ")
    if i < 0:
        return None
    j = text.find("\n", i + 1)
    return i + 1, (j if j >= 0 else len(text))


def postprocess(raw_text, item):
    label, stats = extract_v32.postprocess(raw_text, item)
    stats["title_tag_stripped"] = stats["header_posted_dropped"] = 0
    title = label.get("title") or {}
    if title.get("state") == "known" and isinstance(title.get("value"), str):
        stripped = TAG.sub("", title["value"]).strip()
        if stripped and stripped != title["value"]:
            title["value"] = stripped
            stats["title_tag_stripped"] = 1
    span = _header_line_span(prepare(item).get("text") or "", "게시일")
    start = (label.get("start") or {}).get("raw") or {}
    if span and start.get("state") == "known":
        by_id = {e["id"]: e for e in label["evidence"]}
        ev = [by_id.get(x) for x in start["evidence_ids"]]
        if ev and all(e and e["start"] is not None and span[0] <= e["start"] and e["end"] <= span[1] for e in ev):
            start.update(value=None, state="not_stated", evidence_ids=[])
            stats["header_posted_dropped"] = 1
    return label, stats
