"""팀 체크포인트의 근무조건 확장 계약. v3 학습·평가 모듈은 변경하지 않는다."""

import copy
import json
import re
from typing import Literal

import extract_v3
import extract_v32
import extract_v35
from extract_v3 import Fact, StrictModel, known_ratio  # noqa: F401 -- 실행기 공통 인터페이스

SCHEMA_VERSION = "posting-extract.v4"
PROMPT_VERSION = "teacher-v4.0-work-conditions"
POSTPROCESS_VERSION = "v4.0"
SCALARS = ("salary", "work_hours", "severance")
LISTS = ("insurance", "benefits", "duties")


class Job(extract_v3.Job):
    salary: Fact[str]
    work_hours: Fact[str]
    severance: Fact[str]
    insurance: list[Fact[str]]
    benefits: list[Fact[str]]
    duties: list[Fact[str]]


class Extraction(extract_v3.Extraction):
    schema_version: Literal["posting-extract.v4"]
    jobs: list[Job]


class RawEvidence(StrictModel):
    id: str
    source: Literal["text", "image"]
    quote: str


class RawExtraction(Extraction):
    evidence: list[RawEvidence]


MODEL_SCHEMA = copy.deepcopy(extract_v3.MODEL_SCHEMA)
MODEL_SCHEMA["properties"]["schema_version"] = {"enum": [SCHEMA_VERSION]}
_job = MODEL_SCHEMA["properties"]["jobs"]["items"]
for _key in SCALARS:
    _job["properties"][_key] = extract_v3._fact(extract_v3.STR)
for _key in LISTS:
    _job["properties"][_key] = extract_v3._arr(extract_v3._fact(extract_v3.STR), 40)
_job["required"] = list(_job["properties"])

PROMPT = extract_v32.PROMPT + """

추가 출력 계약: schema_version은 posting-extract.v4이다. jobs의 각 모집 분야에 다음 여섯 필드를 반드시 넣는다.
- salary: 급여/임금. 연봉·월급·시급, 금액 범위, 통화·단위, 세전/세후, 수습·성과급 포함 여부, 협의 조건을 원문 그대로 함께 옮긴다.
- work_hours: 근무시간. 출퇴근 시간, 주당 일수/시간, 교대·잔업 조건을 원문 그대로 옮긴다.
- insurance: 사회보험 문구별 Fact 목록. 4대보험이라고만 적혀 있으면 그 문구 하나만 쓰고 개별 보험을 추정하지 않는다.
- severance: 퇴직금/퇴직연금 지급 방법과 조건을 원문 그대로 옮긴다.
- benefits: 복리후생 문구별 Fact 목록. 사회보험과 퇴직금은 각각의 전용 필드에 담는다.
- duties: 담당업무 문장별 Fact 목록. 자격요건·우대사항을 업무로 바꾸지 않는다.
각 Fact는 기존과 같이 value, state, evidence_ids를 가진다. 새 문자열 값은 인용 근거의 연속된 문구를 그대로 사용한다.
부정 표현(미제공, 미지급, 제외), 제한 조건, 금액 단위를 지우거나 긍정 표현으로 바꾸지 않는다. 법정 의무나 일반 관행을 추정하지 않는다.
공통 조건이라고 명시된 경우만 각 직무에 적용한다. 다른 직무나 다른 고용형태의 조건을 섞지 않는다.
목록 필드도 원문 전체에 없으면 [{"value":null,"state":"not_stated","evidence_ids":[]}], 읽기 어려우면 같은 형식의 unknown 하나를 넣는다.
"""


def build_messages(item, tile_root):
    messages = extract_v32.build_messages(item, tile_root)
    messages[0]["content"] = PROMPT
    return messages


def _parse(raw_text):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("중복 JSON 키")
            result[key] = value
        return result

    def constant(_):
        raise ValueError("유한하지 않은 JSON 숫자")

    data = RawExtraction.model_validate(
        json.loads(raw_text, object_pairs_hook=pairs, parse_constant=constant), strict=True
    ).model_dump()
    ids = [e["id"] for e in data["evidence"]]
    if len(ids) != len(set(ids)) or any(not e["id"].strip() or not e["quote"].strip() for e in data["evidence"]):
        raise ValueError("중복되거나 비어 있는 근거")

    def check(fact):
        refs = fact["evidence_ids"]
        if len(refs) != len(set(refs)) or not set(refs) <= set(ids):
            raise ValueError("잘못된 근거 참조")
        if fact["state"] == "known" and isinstance(fact["value"], str) and not fact["value"].strip():
            raise ValueError("빈 known 문자열")
        if (fact["state"] == "conflicting" and len(refs) < 2) or (fact["state"] == "not_applicable" and not refs):
            raise ValueError("상태를 뒷받침하는 근거 부족")

    extract_v3._walk_facts(data, check)
    return data


def postprocess(raw_text, item):
    data = _parse(raw_text)
    extras = [{key: job.pop(key) for key in SCALARS + LISTS} for job in data["jobs"]]
    data["schema_version"] = extract_v3.SCHEMA_VERSION
    label, stats = extract_v35.postprocess(json.dumps(data, ensure_ascii=False), item)
    label["schema_version"] = SCHEMA_VERSION
    evidence = {e["id"]: e for e in label["evidence"]}
    stats["work_conditions_downgraded"] = 0

    def normalize(value):
        return re.sub(r"\s+", " ", value).strip()

    def ground(fact):
        refs = [ref for ref in fact["evidence_ids"] if ref in evidence]
        state = fact["state"]
        unsupported = state == "known" and not any(
            normalize(fact["value"]) in normalize(evidence[ref]["quote"]) for ref in refs
        )
        if unsupported or (state == "conflicting" and len(refs) < 2) or (state == "not_applicable" and not refs):
            fact.update(value=None, state="unknown")
            stats["work_conditions_downgraded"] += 1
            stats["downgraded"] += state == "known"
        fact["evidence_ids"] = refs

    for job, extra in zip(label["jobs"], extras, strict=True):
        extract_v3._walk_facts(extra, ground)
        job.update(extra)
    return Extraction.model_validate(label, strict=True).model_dump(), stats
