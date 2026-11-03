"""v3.7 후처리에 직무명 앞뒤의 인원·경력·채용·고용형태 꼬리를 지우는 규칙을 더한 v3.8 후처리 (EXP-0156, 정답 기준 불일치로 미채택).

서비스 8B의 직무명 오답 중 다수는 직무는 맞히고 "Backend 개발 (0명)", "AI/빅데이터 경력", "국제 법무 경력 채용 (해외 변호사)",
"계약직 간호사-코디네이터"처럼 인원·경력 조건·채용·고용형태를 붙인 것이었다. 검수 지침은 모집 분야 칸의 직무 이름만 쓴다.
모델 입력·프롬프트는 v3.5와 같으므로 PROMPT_VERSION도 같다. 저장된 원출력에 relabel.py로 다시 적용할 수 있다.
"""

import re

import extract_v37
from extract_v3 import MODEL_SCHEMA, SCHEMA_VERSION, known_ratio, locate  # noqa: F401 -- run_teacher가 같은 이름으로 쓴다
from extract_v32 import PROMPT, PROMPT_VERSION, build_messages, prepare  # noqa: F401

POSTPROCESS_VERSION = "v3.8"
CAREER = r"(?:경력직|경력|신입)"
TAIL_PAREN = re.compile(rf"\s*\((?:\s*\d+\s*명\s*|[^()]*(?:{CAREER}|\d+\s*년)[^()]*)\)\s*$")
TAIL_HIRE = re.compile(rf"(?:\s+{CAREER}?\s*|{CAREER}\s*)채용(?:\s*\([^()]*\))?\s*$")  # "인재채용"처럼 붙은 말은 남긴다
TAIL_CAREER = re.compile(rf"\s+{CAREER}\s*$")
HEAD_TYPE = re.compile(r"^\s*(?:무기계약직|정규직|계약직|인턴)\s+")


def clean_job_name(value):
    """직무명 끝의 인원·경력·채용 꼬리와 앞의 고용형태를 지운 값. 다 지워지면 원래 값."""
    out = value
    for _ in range(3):  # "경력 채용 (해외 변호사)"처럼 꼬리가 겹친 경우
        before = out
        out = TAIL_PAREN.sub("", out)
        out = TAIL_HIRE.sub("", out)
        out = TAIL_CAREER.sub("", out)
        if out == before:
            break
    out = HEAD_TYPE.sub("", out).strip()
    return out or value


def postprocess(raw_text, item):
    label, stats = extract_v37.postprocess(raw_text, item)
    stats["job_name_cleaned"] = 0
    for job in label.get("jobs") or []:
        name = job.get("name") or {}
        if name.get("state") == "known" and isinstance(name.get("value"), str):
            cleaned = clean_job_name(name["value"])
            if cleaned != name["value"]:
                name["value"] = cleaned
                stats["job_name_cleaned"] += 1
    return label, stats
