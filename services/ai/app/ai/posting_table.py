"""저장된 팀 분석을 표로 읽는 순수 변환. 추론·통신·저장을 실행하지 않는다."""

import re
from collections import Counter

from bs4 import BeautifulSoup

from .posting_source import LABELS, MAPPINGS, effective_html, field_value, inspect_input, normalize, raw_object
from .v3_payload import validate_label

DIRECT_FIELDS = {
    "occupation": "name",
    "headcount": "headcount",
    "career": "career_level",
    "employment": "employment_type",
    "location": "location",
}
WORK_FIELDS = {"salary": "salary", "workHours": "work_hours", "severance": "severance"}
LIST_FIELDS = {"insurance": "insurance", "benefits": "benefits", "duties": "duties"}
EDUCATION = re.compile(
    r"^(?:학력\s*[:：]?\s*무관|(?:학력\s*[:：]\s*)?(?:학력\s*무관|"
    r"대학교?\s*졸업|[234]년제\s*졸|초대졸|대졸|고졸|전문대졸|전문학사|학사|석사|박사)"
    r"(?:\s|\(|이상|이하|$))"
)
CAREER_YEARS = re.compile(r"^(?:경력\s*[:：]?\s*\d+\s*년|(?:[가-힣A-Za-z0-9+/·-]+\s+){1,3}경력\s*\d+\s*년)")


def _prepare(job):
    raw = raw_object(job["raw"])
    info = inspect_input(job["html"], raw, job["source"], job["url"])
    return raw, info


def _fields():
    return {
        key: {"key": key, "label": label, "values": [], "status": "unknown", "states": []}
        for key, label in LABELS.items()
    }


def _metadata(analysis):
    names = (
        "status", "model", "run", "lookupState", "promptVersion", "postprocessVersion",
        "inputMode", "analyzedAt", "inputMatchesPosting",
    )
    return {
        **{key: analysis[key] for key in names if key in analysis},
        "inputSnapshotVerified": False,
        "publicationAllowed": False,
        **({"evidenceCheck": "current_text_quote_match"} if analysis else {}),
    }


def _result(input_type, fields, positions, display_source, analysis=None):
    return {
        "inputType": input_type,
        "fields": list(fields.values()),
        "positions": positions,
        "blocks": [],
        "images": [],
        "warnings": [],
        "displaySource": display_source,
        "analysis": _metadata(analysis or {}),
    }


def _visible(text):
    soup = BeautifulSoup(text, "html.parser")
    for element in soup(["script", "style", "iframe", "noscript", "svg", "template"]):
        element.decompose()
    return normalize(soup.get_text(" ", strip=True))


def _current_texts(job, raw):
    # raw와 상세 HTML의 중복은 제거한다. JSON 키·URL·스크립트는 근거 문구로 사용하지 않는다.
    texts = {_visible(effective_html(job["html"], raw))}
    pending = [raw]
    while pending:
        value = pending.pop()
        if isinstance(value, dict):
            pending.extend(value.values())
        elif isinstance(value, list):
            pending.extend(value)
        elif isinstance(value, str) and not re.match(r"^https?://", value.strip()):
            texts.add(_visible(value))
    return [text for text in texts if text]


def _evidence_ids(label, texts):
    return {
        item["id"]
        for item in label["evidence"]
        if item["kind"] == "text"
        and item["verified"] is True
        and 0 <= item["start"] < item["end"]
        and any(normalize(item["quote"]) in text for text in texts)
    }


def _state(fact, evidence_ids):
    if fact["state"] == "known" and not set(fact["evidence_ids"]) <= evidence_ids:
        return "unknown"
    return fact["state"]


def _combined(states):
    # 전체 직무의 불확실성을 한 직무의 known으로 덮지 않는다.
    for state in ("conflicting", "unknown", "known", "not_stated", "not_applicable"):
        if state in states:
            return state
    return "unknown"


def _work_state(fact, valid, evidence):
    state = _state(fact, valid)
    if state == "known" and not any(
        normalize(fact["value"]) in normalize(evidence[ref]["quote"]) for ref in fact["evidence_ids"]
    ):
        return "unknown"
    return state


def _positions(jobs, valid):
    names = [job["name"]["value"] if _state(job["name"], valid) == "known" else f"직무 {i + 1}"
             for i, job in enumerate(jobs)]
    counts, used, result = Counter(names), set(), []
    for index, name in enumerate(names):
        candidate = f"{name} · {index + 1}번" if counts[name] > 1 else name
        while candidate in used:
            candidate += f" · {index + 1}번"
        used.add(candidate)
        result.append(candidate)
    return result


def _add(field, value, position, path, block_id):
    field["values"].append({"text": str(value), "position": position, "blockId": block_id, "sourcePath": path})


def _structured_fields(raw, adapter):
    return [(key, value, "raw." + path) for key, path in MAPPINGS[adapter].items()
            if (value := field_value(raw, path))]


def project_structured(job):
    """모델 결과와 구분되는 확인된 구조화 raw 필드만 읽는다."""
    raw, info = _prepare(job)
    if info["type"] != "structured" or not info["adapter"]:
        raise ValueError("구조화 원본 필드가 없는 공고입니다.")
    fields = _fields()
    for block_id, (key, value, path) in enumerate(_structured_fields(raw, info["adapter"]), 1):
        _add(fields[key], value, None, path, block_id)
        fields[key].update(status="known", states=[{"position": None, "status": "known"}])
    return _result("structured", fields, [], "structured_source")


def project(job, analysis):
    """유효한 중앙 ok 결과만 투영한다. 대기·실패 상태는 호출 계층이 유지한다."""
    if analysis.get("status") != "ok" or analysis.get("inputMatchesPosting") is not True:
        raise ValueError("원문 식별자가 일치하는 저장 분석 성공 결과가 필요합니다.")
    label = analysis.get("label")
    validate_label(label)
    raw, info = _prepare(job)
    if info["type"] == "image":
        return _result("image", {}, [], "original_images", analysis)
    valid = _evidence_ids(label, _current_texts(job, raw))
    fields, positions = _fields(), _positions(label["jobs"], valid)
    evidence = {item["id"]: item for item in label["evidence"]}
    block_id = 0
    for index, (job_result, position) in enumerate(zip(label["jobs"], positions, strict=True)):
        states = {key: "unknown" for key in fields}
        for key, source in DIRECT_FIELDS.items():
            fact = job_result[source]
            states[key] = _state(fact, valid)
            if states[key] == "known":
                block_id += 1
                value = f"{fact['value']}명" if key == "headcount" else fact["value"]
                _add(fields[key], value, position, f"analysis.label.jobs[{index}].{source}", block_id)
        preferred_states = []
        for item_index, fact in enumerate(job_result["preferred"]):
            state = _state(fact, valid)
            preferred_states.append(state)
            if state == "known":
                block_id += 1
                _add(fields["preferred"], fact["value"], position,
                     f"analysis.label.jobs[{index}].preferred[{item_index}]", block_id)
        states["preferred"] = _combined(preferred_states)
        if label["schema_version"] == "posting-extract.v4":
            for key, source in (WORK_FIELDS | LIST_FIELDS).items():
                facts = job_result[source] if key in LIST_FIELDS else [job_result[source]]
                work_states = []
                for item_index, fact in enumerate(facts):
                    state = _work_state(fact, valid, evidence)
                    work_states.append(state)
                    if state == "known":
                        block_id += 1
                        path = f"analysis.label.jobs[{index}].{source}"
                        if key in LIST_FIELDS:
                            path += f"[{item_index}]"
                        _add(fields[key], fact["value"], position, path, block_id)
                states[key] = _combined(work_states)
        for item_index, fact in enumerate(job_result["requirements"]):
            if _state(fact, valid) != "known":
                continue
            text = normalize(fact["value"])
            # 학위의 필수 기준과 괄호 속 우대 전공을 구분하며 원문의 연속된 앞부분만 사용한다.
            preference = re.search(r"\s*\([^)]*(?:우대|우선)[^)]*\)\s*$", text)
            preferred_major = None
            if EDUCATION.match(text) and preference and re.search(r"전공|계열|학과", preference.group()):
                preferred_major = preference.group().strip()[1:-1].strip()
                text = text[:preference.start()].rstrip()
            if re.search(r"우대|우선", text):
                continue
            # 요구 조건에서 가져올 때는 모델 요약 대신 근거 인용에 실제로 있는 문구만 보완한다.
            if not any(text in normalize(evidence[ref]["quote"]) for ref in fact["evidence_ids"]):
                continue
            key = "education" if EDUCATION.match(text) else "career" if CAREER_YEARS.match(text) else None
            if key is None or states[key] == "conflicting":
                continue
            block_id += 1
            _add(fields[key], text, position, f"analysis.label.jobs[{index}].requirements[{item_index}]", block_id)
            states[key] = "known"
            if (key == "education" and preferred_major
                    and any(preferred_major in normalize(evidence[ref]["quote"]) for ref in fact["evidence_ids"])
                    and not any(normalize(value["text"]) == preferred_major and value["position"] == position
                                for value in fields["preferred"]["values"])):
                block_id += 1
                _add(fields["preferred"], preferred_major, position,
                     f"analysis.label.jobs[{index}].requirements[{item_index}]", block_id)
                preferred_states.append("known")
                states["preferred"] = _combined(preferred_states)
        # raw의 목록 필드를 복수 직무 모두에 공통 조건처럼 적용하지 않는다.
        if len(positions) == 1 and info["adapter"]:
            for key, value, path in _structured_fields(raw, info["adapter"]):
                if states[key] != "unknown":
                    continue
                block_id += 1
                _add(fields[key], value, position, path, block_id)
                states[key] = "known"
        for key, state in states.items():
            fields[key]["states"].append({"position": position, "status": state})
    for field in fields.values():
        field["status"] = _combined([item["status"] for item in field["states"]])
    return _result(info["type"], fields, positions, "team_analysis", analysis)
