"""생산자 v3/v4 결과의 소비 필드·상태·JSON 형식 검사. 생성 스키마는 정의하지 않는다."""

import json
import math

STATES = {"known", "not_stated", "unknown", "conflicting", "not_applicable"}
CAREER = {"신입", "경력", "신입·경력", "무관"}
PRECISION = {"datetime", "date", "rolling", "until_filled", "unknown"}
UNITS = {"character": "characters", "byte": "bytes", "word": "words"}
SCHEMA_VERSIONS = ("posting-extract.v3", "posting-extract.v4")
WORK_SCALARS = ("salary", "work_hours", "severance")
WORK_LISTS = ("insurance", "benefits", "duties")


class InvalidOutput(ValueError):
    def __init__(self, path):
        self.path = path


def require_object(value, keys, path):
    if not isinstance(value, dict) or set(value) != set(keys):
        raise InvalidOutput(path)


def validate_sampling(value):
    """확인된 v3 실행 설정만 허용하고 원형은 바꾸지 않는다."""
    required = {"temperature", "max_tokens"}
    optional = {"repetition_penalty", "top_p", "banned_whitespace_tokens"}
    if not isinstance(value, dict) or not required <= value.keys() or value.keys() - required - optional:
        raise InvalidOutput("record.sampling")
    bounds = {"temperature": (0, 2, True), "repetition_penalty": (0, None, False), "top_p": (0, 1, False)}
    for key, (low, high, inclusive) in bounds.items():
        if key not in value:
            continue
        number = value[key]
        if (
            type(number) not in (int, float)
            or not math.isfinite(number)
            or (number < low if inclusive else number <= low)
            or (high is not None and number > high)
        ):
            raise InvalidOutput("record.sampling." + key)
    if type(value["max_tokens"]) is not int or value["max_tokens"] <= 0:
        raise InvalidOutput("record.sampling.max_tokens")
    if "banned_whitespace_tokens" in value:
        count = value["banned_whitespace_tokens"]
        if type(count) is not int or not 0 <= count <= 1024:
            raise InvalidOutput("record.sampling.banned_whitespace_tokens")


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _list(value, path, maximum=512):
    if not isinstance(value, list) or len(value) > maximum:
        raise InvalidOutput(path)
    return value


def _fact(value, kind, path, choices=None):
    require_object(value, ("value", "state", "evidence_ids"), path)
    state, val, ids = value["state"], value["value"], value["evidence_ids"]
    _list(ids, path + ".evidence_ids")
    if not isinstance(state, str) or state not in STATES or any(not _text(x) for x in ids):
        raise InvalidOutput(path)
    if len(set(ids)) != len(ids):
        raise InvalidOutput(path)
    if state == "known":
        if type(val) is not kind or not ids or (kind is str and not val.strip()):
            raise InvalidOutput(path)
        if (kind is int and val < 0) or (choices is not None and val not in choices):
            raise InvalidOutput(path)
    elif val is not None:
        raise InvalidOutput(path)
    if (state == "conflicting" and len(ids) < 2) or (state == "not_applicable" and not ids):
        raise InvalidOutput(path)


def iter_facts(label):
    """버전에 있는 필드만 열거한다. 기존 v3에 새 항목을 추정해 넣지 않는다."""
    for key in ("title", "company_name", "company_type", "application_url"):
        yield key, label[key], str, None
    for i, job in enumerate(label["jobs"]):
        for key in ("name", "career_level", "employment_type", "location", "headcount"):
            yield (
                f"jobs[{i}].{key}",
                job[key],
                int if key == "headcount" else str,
                CAREER if key == "career_level" else None,
            )
        if label["schema_version"] == "posting-extract.v4":
            for key in WORK_SCALARS:
                yield f"jobs[{i}].{key}", job[key], str, None
        for key in ("requirements", "preferred") + (WORK_LISTS if label["schema_version"] == "posting-extract.v4" else ()):
            for j, fact in enumerate(job[key]):
                yield f"jobs[{i}].{key}[{j}]", fact, str, None
    for key in ("start", "end"):
        yield key + ".raw", label[key]["raw"], str, None
    for i, question in enumerate(label["questions"]["items"]):
        for key, kind in (
            ("order", int),
            ("text", str),
            ("max_length", int),
            ("length_unit", str),
            ("count_spaces", bool),
        ):
            yield f"questions.items[{i}].{key}", question[key], kind, set(UNITS) if key == "length_unit" else None


def validate_label(label, *, raw=False):
    require_object(
        label,
        (
            "schema_version",
            "title",
            "company_name",
            "company_type",
            "jobs",
            "start",
            "end",
            "application_url",
            "questions",
            "evidence",
            "issues",
        ),
        "label",
    )
    if label["schema_version"] not in SCHEMA_VERSIONS:
        raise InvalidOutput("schema_version")
    extra = WORK_SCALARS + WORK_LISTS if label["schema_version"] == "posting-extract.v4" else ()
    for i, job in enumerate(_list(label["jobs"], "jobs", 100)):
        require_object(
            job,
            ("name", "career_level", "employment_type", "location", "headcount", "requirements", "preferred") + extra,
            f"jobs[{i}]",
        )
        for key in ("requirements", "preferred") + (WORK_LISTS if extra else ()):
            _list(job[key], f"jobs[{i}].{key}")
    for key in ("start", "end"):
        require_object(label[key], ("raw", "precision"), key)
        if not isinstance(label[key]["precision"], str) or label[key]["precision"] not in PRECISION:
            raise InvalidOutput(key + ".precision")
    questions = label["questions"]
    require_object(questions, ("status", "items"), "questions")
    if questions["status"] not in ("complete", "partial", "unreadable"):
        raise InvalidOutput("questions.status")
    for i, question in enumerate(_list(questions["items"], "questions.items", 100)):
        require_object(
            question, ("order", "text", "max_length", "length_unit", "count_spaces"), f"questions.items[{i}]"
        )
    for path, fact, kind, choices in iter_facts(label):
        _fact(fact, kind, path, choices)
    seen = set()
    for i, evidence in enumerate(_list(label["evidence"], "evidence")):
        path = f"evidence[{i}]"
        keys = ("id", "source", "quote") if raw else ("id", "kind", "document_id", "start", "end", "quote", "verified")
        require_object(evidence, keys, path)
        if not _text(evidence["id"]) or evidence["id"] in seen or not _text(evidence["quote"]):
            raise InvalidOutput(path)
        seen.add(evidence["id"])
        kind = evidence["source" if raw else "kind"]
        if kind not in ("text", "image"):
            raise InvalidOutput(path)
        if not raw:
            if type(evidence["verified"]) is not bool:
                raise InvalidOutput(path + ".verified")
            if kind == "text" and (
                not _text(evidence["document_id"])
                or type(evidence["start"]) is not int
                or type(evidence["end"]) is not int
            ):
                raise InvalidOutput(path)
            if kind == "image" and any(evidence[k] is not None for k in ("document_id", "start", "end")):
                raise InvalidOutput(path)
    if any(not isinstance(x, str) for x in _list(label["issues"], "issues")):
        raise InvalidOutput("issues")
    for path, fact, _, _ in iter_facts(label):
        if any(ref not in seen for ref in fact["evidence_ids"]):
            raise InvalidOutput(path + ".evidence_ids")


def parse_raw_json(raw):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise InvalidOutput("raw.duplicate_key")
            result[key] = value
        return result

    def constant(_):
        raise InvalidOutput("raw.non_finite")

    return json.loads(raw, object_pairs_hook=pairs, parse_constant=constant)
