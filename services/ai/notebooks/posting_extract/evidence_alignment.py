"""모델 값은 그대로 두고 유일한 원문 위치로 잘못된 인용 참조만 연결한다."""

import hashlib
import json
import re

from collector.condition_audit import (
    BENEFITS,
    CONTROL,
    FIELDS,
    INSURANCE,
    NEGATIVE,
    RETIREMENT,
    WORK_SCHEDULE,
    is_employer_allowance,
    is_explicit_preference,
)

CLAUSE_BREAK = re.compile(r"[,;\n*•]")


def _clause(text, start, end):
    left, right = 0, len(text)
    for separator in CLAUSE_BREAK.finditer(text):
        if separator.end() <= start:
            left = separator.end()
        elif separator.start() >= end:
            right = separator.start()
            break
    return text[left:right]


def align(raw_json, item):
    """근거가 없는 known 문자열의 유일한 원문 일치만 별도 raw 조립본에 반영한다.

    반환 이력은 원문 대신 위치·참조·해시만 가진다. 원출력의 값·기존 근거·다른
    사실은 보존하며, 수정할 참조가 없으면 입력 문자열 자체를 반환한다.
    """
    from extract_v4 import _parse

    data = _parse(raw_json, allow_controls=True)
    if len(data["jobs"]) != 1:
        # 원문에서 한 번 나온다는 사실만으로 다중 직무의 소속을 증명할 수 없다.
        return raw_json, []
    text = item.get("text") or ""
    evidence = {entry["id"]: entry for entry in data["evidence"]}
    repairs = []
    for job_index, job in enumerate(data["jobs"]):
        for key in ("name", "requirements", "preferred", *FIELDS):
            collection = job[key]
            facts = collection if isinstance(collection, list) else [collection]
            for fact_index, fact in enumerate(facts):
                value = fact["value"]
                if (fact["state"] != "known" or not isinstance(value, str)
                        or not value.strip() or CONTROL.search(value)):
                    continue
                if any(
                    evidence[ref]["source"] == "text"
                    and evidence[ref]["quote"] in text
                    and value in evidence[ref]["quote"]
                    for ref in fact["evidence_ids"]
                ):
                    continue
                start = text.find(value)
                if start < 0 or text.find(value, start + 1) >= 0:
                    continue
                end = start + len(value)
                if any(match.group() not in value for match in NEGATIVE.finditer(_clause(text, start, end))):
                    continue

                index = len(data["evidence"]) + 1
                ref = f"alignment_{index}"
                while ref in evidence:
                    index += 1
                    ref = f"alignment_{index}"
                entry = {"id": ref, "source": "text", "quote": value}
                previous_refs = list(fact["evidence_ids"])
                data["evidence"].append(entry)
                evidence[ref] = entry
                fact["evidence_ids"] = [ref]
                path = f"jobs[{job_index}].{key}"
                if isinstance(collection, list):
                    path += f"[{fact_index}]"
                digest = hashlib.sha256(value.encode("utf-8")).hexdigest()
                repairs.append({"path": path, "previous_refs": previous_refs, "new_refs": [ref],
                                "start": start, "end": end, "value_sha256": digest, "quote_sha256": digest})
    return (json.dumps(data, ensure_ascii=False), repairs) if repairs else (raw_json, [])


def deduplicate(raw_json, item):
    """전용 항목과 완전히 같은, 원문으로 확인된 분류 중복만 제거한다.

    섞인 문구를 부분 삭제하거나 누락 필드를 채우지 않는다. 경로는 보정 전 raw를
    기준으로 기록하므로 여러 목록에서 삭제해도 삭제 사실을 그대로 재현할 수 있다.
    """
    from extract_v4 import _parse

    data = _parse(raw_json, allow_controls=True)
    if len(data["jobs"]) != 1:
        return raw_json, []
    text = item.get("text") or ""
    job = data["jobs"][0]
    evidence = {entry["id"]: entry for entry in data["evidence"]}

    def supported(fact):
        return any(evidence[ref]["source"] == "text" and evidence[ref]["quote"] in text
                   and fact["value"] in evidence[ref]["quote"] for ref in fact["evidence_ids"])

    canonical = {"benefits": [], "preferred": [], "requirements": []}
    severance = job["severance"]
    if severance["state"] == "known" and re.search(RETIREMENT, severance["value"]):
        canonical["benefits"].append(("jobs[0].severance", severance))
    for index, fact in enumerate(job["insurance"]):
        if fact["state"] == "known" and re.search(INSURANCE, fact["value"]):
            canonical["benefits"].append((f"jobs[0].insurance[{index}]", fact))
    hours = job["work_hours"]
    if (hours["state"] == "known" and WORK_SCHEDULE.search(hours["value"])
            and not re.search(f"{BENEFITS}|{INSURANCE}|{RETIREMENT}", hours["value"])):
        canonical["benefits"].append(("jobs[0].work_hours", hours))
    for index, fact in enumerate(job["benefits"]):
        if (fact["state"] == "known" and is_employer_allowance(fact["value"])
                and not WORK_SCHEDULE.search(fact["value"])
                and not re.search(f"{INSURANCE}|{RETIREMENT}", fact["value"])):
            canonical["preferred"].append((f"jobs[0].benefits[{index}]", fact))
    for index, fact in enumerate(job["preferred"]):
        if fact["state"] == "known" and is_explicit_preference(fact["value"]):
            canonical["requirements"].append((f"jobs[0].preferred[{index}]", fact))

    repairs = []
    for key, candidates in canonical.items():
        kept = []
        for index, fact in enumerate(job[key]):
            value = fact["value"]
            target = next((path for path, reference in candidates if reference["value"] == value
                           and supported(reference)), None)
            start = text.find(value) if isinstance(value, str) and value else -1
            if (fact["state"] != "known" or target is None or not supported(fact) or start < 0
                    or CONTROL.search(value) or text.find(value, start + 1) >= 0
                    or any(match.group() not in value
                           for match in NEGATIVE.finditer(_clause(text, start, start + len(value))))):
                kept.append(fact)
                continue
            serialized = json.dumps(fact, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
            repairs.append({"kind": "remove_duplicate", "path": f"jobs[0].{key}[{index}]",
                            "canonical_path": target,
                            "removed_fact_sha256": hashlib.sha256(serialized.encode("utf-8")).hexdigest()})
        job[key] = kept
    if not repairs:
        return raw_json, []
    return json.dumps(data, ensure_ascii=False), repairs
