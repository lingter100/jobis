"""결과 과제의 정답을 로컬 원본과 대조한다. 브라우저 조작·GPU 학습은 하지 않는다."""

import argparse
import hashlib
import json
import re
from collections import Counter
from datetime import datetime
from pathlib import Path
from urllib.parse import urljoin, urlsplit

from .contract import digest, normalize
from .demonstration_dataset import AUTH, ID, SENSITIVE, require
from .trace_capture import private_destination, write_json

VERSION = "application-outcome.v1"
REF = re.compile(r"(?:profile|answers|files|skills|photo|application)\.[a-zA-Z][a-zA-Z0-9_.]{0,120}\Z")
TASKS = {"questions", "field_mapping", "persisted_result"}
LEVELS = {"field_value", "section_text", "attachment_name", "file_sha256", "image_loaded"}
CATEGORIES = {"basic", "photo", "education", "career", "qualification", "language", "activity", "attachment", "essay"}
CHECKS = {"source_checked", "personal_data_removed", "field_scope_checked", "authorization_checked"}


class EvidenceStore:
    """명시한 파일/바이트 구간만 읽으며 원본 도구 코드를 실행하지 않는다."""

    def __init__(self, sources):
        self.sources = sources
        self.cache = {}

    def raw(self, key):
        require(key in self.sources, "SOURCE_MISSING")
        if key not in self.cache:
            spec = self.sources[key]
            require(re.fullmatch(r"[0-9a-f]{64}", spec["sha256"]), "SOURCE_HASH_INVALID")
            size, offset = spec["size"], spec.get("offset", 0)
            require(type(size) is int and 0 < size <= 20_000_000, "SOURCE_SIZE_INVALID")
            require(type(offset) is int and offset >= 0, "SOURCE_OFFSET_INVALID")
            path = Path(spec["path"])
            require(path.is_file() and not path.is_symlink(), "SOURCE_FILE_INVALID")
            if "offset" not in spec:
                require(path.stat().st_size == size, "SOURCE_SIZE_MISMATCH")
            with path.open("rb") as stream:
                stream.seek(offset)
                data = stream.read(size)
            require(len(data) == size and hashlib.sha256(data).hexdigest() == spec["sha256"], "SOURCE_HASH_MISMATCH")
            encoding = spec.get("encoding", "utf-8-sig")
            require(encoding in {"utf-8-sig", "sha256"}, "SOURCE_ENCODING_INVALID")
            self.cache[key] = spec["sha256"] if encoding == "sha256" else data.decode("utf-8-sig")
        return self.cache[key]

    def read(self, ref):
        require(isinstance(ref, dict) and "source" in ref, "EVIDENCE_REF_INVALID")
        require(set(ref) <= {"source", "pointer", "start", "end"}, "EVIDENCE_REF_INVALID")
        value = self.raw(ref["source"])
        if "pointer" in ref:
            pointer = ref["pointer"]
            require(isinstance(pointer, str) and (pointer == "" or pointer.startswith("/")), "POINTER_INVALID")
            value = json.loads(value)
            for raw_part in pointer.split("/")[1:]:
                part = raw_part.replace("~1", "/").replace("~0", "~")
                value = value[int(part)] if isinstance(value, list) else value[part]
        if "start" in ref or "end" in ref:
            start, end = ref.get("start"), ref.get("end")
            require(isinstance(value, str), "SPAN_SOURCE_NOT_TEXT")
            require(type(start) is int and type(end) is int and 0 <= start < end <= len(value), "SPAN_INVALID")
            value = value[start:end]
        return value


def comparable(value, mode):
    require(mode in {"exact", "whitespace", "date_separator", "year_month", "phone_digits"}, "COMPARISON_MODE_INVALID")
    if mode == "exact":
        return value
    require(isinstance(value, str), "COMPARISON_TEXT_REQUIRED")
    if mode == "whitespace":
        return normalize(value)
    if mode == "year_month":
        # 실제 양식이 연월만 보관할 때만 호출자가 명시한다. 일자 일치로 승격하지 않는다.
        if re.fullmatch(r"[0-9]{6}", value):
            value = value[:4] + "-" + value[4:]
        require(re.fullmatch(r"\d{4}[-./]\d{2}(?:[-./]\d{2})?", value), "DATE_FORMAT_INVALID")
        canonical = re.sub(r"[-./]", "-", value)
        try:
            datetime.strptime(canonical, "%Y-%m-%d" if len(canonical) == 10 else "%Y-%m")
        except ValueError as exc:
            raise ValueError("DATE_FORMAT_INVALID") from exc
        return canonical[:7]
    if mode == "date_separator":
        require(re.fullmatch(r"\d{4}[-./]\d{2}[-./]\d{2}", value), "DATE_FORMAT_INVALID")
        return re.sub(r"[-./]", "-", value)
    require(re.fullmatch(r"[\d+() -]+", value), "PHONE_FORMAT_INVALID")
    return re.sub(r"\D", "", value)


def comparison(expected, observed, mode):
    if observed is None or observed == "":
        return "missing"
    return "match" if comparable(expected, mode) == comparable(observed, mode) else "mismatch"


def verify_file_digest(level, expected, observed, mode, binding, store):
    """파일명/성공 플래그를 바이너리 동일성으로 승격하지 않는다."""
    if level != "file_sha256":
        return
    require(mode == "exact", "FILE_HASH_COMPARISON_INVALID")
    require(isinstance(expected, str) and re.fullmatch(r"[0-9a-f]{64}", expected), "FILE_HASH_EXPECTED_INVALID")
    spec = store.sources[binding["source"]]
    require(
        set(binding) == {"source"} and spec.get("encoding") == "sha256" and "offset" not in spec,
        "FILE_HASH_ORIGINAL_REQUIRED",
    )
    if observed is not None and observed != "":
        require(isinstance(observed, str) and re.fullmatch(r"[0-9a-f]{64}", observed), "FILE_HASH_OBSERVED_INVALID")


def clean_payload(value, private_values):
    text = json.dumps(value, ensure_ascii=False)
    require(not SENSITIVE.search(text), "SENSITIVE_TEXT_DETECTED")
    require(not re.search(r"[A-Za-z]:[\\/]Users[\\/]|data:image/", text), "PRIVATE_PATH_OR_IMAGE")
    require(not any(v and len(v) >= 3 and v in text for v in private_values), "KNOWN_PRIVATE_VALUE")


def persistence_time(proof, store):
    """저장 호출과 저장된 초안의 관찰을 구별하며 실패한 호출을 승격하지 않는다."""
    mode = proof.get("persistence_mode", "save_event")
    require(mode in {"save_event", "observed_draft"}, "PERSISTENCE_MODE_INVALID")
    if mode == "save_event":
        require("draft_checkpoint" not in proof, "PERSISTENCE_PROOF_MIXED")
        return store.read(proof["save_time"])
    require(proof["readback_stage"] == "draft" and "save_time" not in proof, "PERSISTENCE_PROOF_MIXED")
    checkpoint = store.read(proof["draft_checkpoint"])
    require(isinstance(checkpoint, dict) and set(checkpoint) == {"at", "url", "snapshot"}, "CHECKPOINT_INVALID")
    snapshot, url = checkpoint["snapshot"], checkpoint["url"]
    link, marker = store.read(proof["application_link"]), store.read(proof["saved_marker"])
    reopened = store.read(proof["reopened_url"])
    require(all(isinstance(v, str) and v for v in [snapshot, url, link, marker, reopened]), "CHECKPOINT_INVALID")
    require(marker in snapshot and re.search(r"마지막\s*저장|last\s*saved", marker, re.IGNORECASE), "SAVED_MARKER_NOT_GROUNDED")
    require(re.search(r"작성\s*중인\s*지원서|draft", snapshot, re.IGNORECASE), "DRAFT_STATE_NOT_GROUNDED")
    require(link in snapshot and urlsplit(url).scheme in {"https", "http"}, "DRAFT_LINK_NOT_GROUNDED")
    absolute = urljoin(url, link)
    require(urlsplit(absolute).netloc == urlsplit(url).netloc and absolute == reopened, "DRAFT_APPLICATION_MISMATCH")
    return checkpoint["at"]


def verify_order(proof, store):
    require(proof["readback_stage"] in {"draft", "submitted_readonly"}, "READBACK_STAGE_INVALID")
    times = [persistence_time(proof, store), store.read(proof["reopen_time"]), store.read(proof["read_time"])]
    try:
        times = [datetime.fromisoformat(t) for t in times]
    except (ValueError, TypeError, AttributeError) as exc:
        raise ValueError("TIME_INVALID") from exc
    require(all(t.tzinfo is not None for t in times), "TIME_INVALID")
    require(times[0] < times[1] <= times[2], "READBACK_ORDER_INVALID")


def verify_question_limit(question, evidence, proof, store):
    """명시 단위 또는 한국어 입력 후 실측 카운터로 분량을 검증한다."""
    match = re.search(r"최대\s*([\d,]+)\s*(자|bytes?|단어)", evidence, re.IGNORECASE)
    if not match:
        match = re.search(r"([\d,]+)\s*(자|bytes?|단어)\s*이내", evidence, re.IGNORECASE)
    interval = re.fullmatch(r"\s*([\d,]+)\s*[~～]\s*([\d,]+)\s*(자|bytes?|단어)\s*", evidence, re.IGNORECASE)
    if interval:
        minimum, maximum = (int(interval[i].replace(",", "")) for i in (1, 2))
        require(0 <= minimum <= maximum and maximum == question["max_length"], "LIMIT_NOT_GROUNDED")
        unit = "character" if interval[3] == "자" else "word" if interval[3] == "단어" else "byte"
        require(question["length_unit"] == unit, "UNIT_NOT_GROUNDED")
        return
    if match:
        require(int(match[1].replace(",", "")) == question["max_length"], "LIMIT_NOT_GROUNDED")
        unit = "character" if match[2] == "자" else "word" if match[2] == "단어" else "byte"
        require(question["length_unit"] == unit, "UNIT_NOT_GROUNDED")
        return
    counter = re.fullmatch(r"([\d,]+)\s*/\s*([\d,]+)", evidence.strip())
    require(counter and int(counter[2].replace(",", "")) == question["max_length"], "LIMIT_NOT_GROUNDED")
    sample = proof.get("counter_samples", {}).get(question["id"])
    require(isinstance(sample, dict) and set(sample) == {"value", "display"}, "COUNTER_SAMPLE_REQUIRED")
    value, display = store.read(sample["value"]), store.read(sample["display"])
    require(isinstance(value, str) and value and isinstance(display, str), "COUNTER_SAMPLE_INVALID")
    after = re.fullmatch(r"([\d,]+)\s*/\s*([\d,]+)", display.strip())
    require(after and int(after[2].replace(",", "")) == question["max_length"], "COUNTER_SAMPLE_INVALID")
    require(int(after[1].replace(",", "")) == len(value), "COUNTER_VALUE_MISMATCH")
    # ASCII만 있거나 한 글자짜리 단어뿐이면 byte/word와 구별할 근거가 없다.
    require(len(value.encode("utf-8")) != len(value) and len(value.split()) != len(value), "COUNTER_UNIT_AMBIGUOUS")
    require(question["length_unit"] == "character", "UNIT_NOT_GROUNDED")


def validate_case(case, store, bindings, private_values):
    require(case["schema_version"] == VERSION, "CASE_VERSION_INVALID")
    require(case["task"] in TASKS, "TASK_INVALID")
    for key in ["id", "site_family", "group_id"]:
        require(isinstance(case[key], str) and ID.fullmatch(case[key]), "CASE_ID_INVALID")
    require(case["origin"] in {"historical", "live", "synthetic"}, "ORIGIN_INVALID")
    require(case["category"] in CATEGORIES, "CATEGORY_INVALID")
    inp, target, proof = case["input"], case["target"], case["proof"]
    clean_payload({"input": inp, "target": target}, private_values)
    require(not any(k in inp for k in ["gold", "outcome", "review", "curation_label"]), "ANSWER_IN_INPUT")
    input_keys = {
        "questions": {"text", "condition"},
        "field_mapping": {"field", "materials"},
        "persisted_result": {"field"},
    }
    require(set(inp) == input_keys[case["task"]], "INPUT_SCHEMA_INVALID")
    source = store.read(proof["observation"])
    require(isinstance(source, str), "OBSERVATION_NOT_TEXT")
    if case["task"] == "questions":
        require(
            set(target) == {"status", "questions"} and target["status"] in {"observed", "partial", "none_observed"},
            "QUESTIONS_INVALID",
        )
        if target["status"] == "none_observed":
            # 현재 관찰 범위만 부정한다. 로그인 뒤/숨은 조건부 문항까지 없다는 뜻이 아니다.
            require(target["questions"] == [], "NEGATIVE_QUESTIONS_NOT_EMPTY")
            require(inp["text"] == source and bool(inp["condition"]), "NEGATIVE_OBSERVATION_INCOMPLETE")
            require(proof.get("visible_form_reviewed") is True, "NEGATIVE_REVIEW_REQUIRED")
            return case
        require(isinstance(target["questions"], list) and target["questions"], "QUESTIONS_EMPTY")
        seen = set()
        for q in target["questions"]:
            require(
                set(q) == {"id", "text", "max_length", "length_unit", "required", "count_spaces", "condition"},
                "QUESTION_SCHEMA_INVALID",
            )
            require(ID.fullmatch(q["id"]) and q["id"] not in seen, "QUESTION_ID_INVALID")
            seen.add(q["id"])
            require(isinstance(q["text"], str) and q["text"] and q["text"] in source, "QUESTION_NOT_GROUNDED")
            require(q["text"] in inp["text"], "QUESTION_NOT_IN_INPUT")
            if q["max_length"] is not None:
                require(type(q["max_length"]) is int and q["max_length"] > 0, "QUESTION_LIMIT_INVALID")
                evidence = store.read(proof["limits"][q["id"]])
                require(evidence in source and evidence in inp["text"], "LIMIT_NOT_IN_OBSERVATION")
                verify_question_limit(q, evidence, proof, store)
            else:
                require(q["length_unit"] is None, "UNIT_WITHOUT_LIMIT")
            if q["count_spaces"] is not None:
                require(type(q["count_spaces"]) is bool, "SPACE_COUNT_INVALID")
                space_text = store.read(proof["spaces"][q["id"]])
                require(space_text in source and space_text in inp["text"], "SPACE_COUNT_NOT_IN_OBSERVATION")
                markers = set(re.findall(r"공백\s*(포함|제외)", space_text))
                require(markers == {"포함" if q["count_spaces"] else "제외"}, "SPACE_COUNT_NOT_GROUNDED")
            require(q["required"] is None or type(q["required"]) is bool, "REQUIRED_INVALID")
            if q["required"] is not None:
                required_text = store.read(proof["required"][q["id"]])
                require(required_text in source and required_text in inp["text"], "REQUIRED_NOT_IN_OBSERVATION")
                require(
                    ("*" in required_text or "필수" in required_text) if q["required"] else "선택" in required_text,
                    "REQUIRED_NOT_GROUNDED",
                )
            require(q["condition"] == inp.get("condition"), "CONDITION_MISMATCH")
    else:
        field = inp["field"]
        require(set(field) in ({"id", "label", "kind"}, {"id", "label", "kind", "section"}), "FIELD_SCHEMA_INVALID")
        require(field["label"] and field["label"] in source, "FIELD_NOT_GROUNDED")
        require(isinstance(field["id"], str) and ID.fullmatch(field["id"]), "FIELD_ID_INVALID")
        require(
            field["kind"]
            in {
                "text",
                "date",
                "number",
                "combobox",
                "radio",
                "readonly",
                "file",
                "textarea",
                "repeat_group",
                "section",
                "image",
            },
            "FIELD_KIND_INVALID",
        )
        if "section" in field:
            require(field["section"] and field["section"] in source, "SECTION_NOT_GROUNDED")
        require(target["field_id"] == field["id"], "FIELD_ID_MISMATCH")
        if case["task"] == "field_mapping":
            require(set(target) == {"field_id", "material_ref", "decision"}, "MAPPING_SCHEMA_INVALID")
            materials = {m["ref"]: m for m in inp["materials"]}
            require(len(materials) == len(inp["materials"]), "DUPLICATE_MATERIAL")
            for ref, material in materials.items():
                require(REF.fullmatch(ref) and not AUTH.search(ref), "MATERIAL_REF_INVALID")
                require(set(material) == {"ref", "label", "kind", "status"}, "MATERIAL_SCHEMA_INVALID")
                require(material["status"] in {"approved", "unverified", "not_applicable"}, "MATERIAL_STATUS_INVALID")
                require(
                    material["kind"] in {"text", "file", "absence"}
                    and isinstance(material["label"], str)
                    and material["label"],
                    "MATERIAL_KIND_INVALID",
                )
            decision, ref = target["decision"], target["material_ref"]
            require(
                decision in {"fill", "select", "upload", "verify_existing", "leave_empty", "needs_review"},
                "MAPPING_DECISION_INVALID",
            )
            if decision in {"needs_review", "leave_empty"}:
                require(ref is None, "NONWRITE_REFERENCE")
                require(not any(m["status"] == "approved" for m in materials.values()), "APPROVED_MATERIAL_IGNORED")
                expected_status = "unverified" if decision == "needs_review" else "not_applicable"
                require(
                    materials and all(m["status"] == expected_status for m in materials.values()),
                    "NONWRITE_STATUS_INVALID",
                )
                require(isinstance(store.read(proof["material_evidence"]), str), "NONWRITE_EVIDENCE_MISSING")
            else:
                allowed_kinds = {
                    "fill": {"text", "date", "number", "textarea"},
                    "select": {"combobox", "radio"},
                    "upload": {"file"},
                    "verify_existing": {"readonly"},
                }
                require(field["kind"] in allowed_kinds[decision], "ACTION_FIELD_KIND_MISMATCH")
                require(
                    ref in materials and materials[ref]["status"] == "approved" and ref in bindings,
                    "MATERIAL_NOT_APPROVED",
                )
                require(proof["binding"] == ref, "BINDING_MISMATCH")
                expected = store.read(bindings[ref])
                observed = store.read(proof["readback"])
                require(proof["level"] in LEVELS - {"image_loaded"}, "MAPPING_LEVEL_INVALID")
                verify_file_digest(proof["level"], expected, observed, proof["mode"], bindings[ref], store)
                require(comparison(expected, observed, proof["mode"]) == "match", "MAPPING_READBACK_MISMATCH")
                verify_order(proof, store)
        else:
            require(set(target) == {"field_id", "status", "level"}, "RESULT_SCHEMA_INVALID")
            require(target["level"] in LEVELS, "RESULT_LEVEL_INVALID")
            require(proof["binding"] in bindings, "RESULT_BINDING_MISSING")
            expected = store.read(bindings[proof["binding"]])
            observed = store.read(proof["readback"])
            verify_file_digest(target["level"], expected, observed, proof["mode"], bindings[proof["binding"]], store)
            result = comparison(expected, observed, proof["mode"])
            require(target["status"] == result, "RESULT_LABEL_MISMATCH")
            require(target["level"] == proof["level"], "RESULT_LEVEL_MISMATCH")
            if target["level"] == "image_loaded":
                require(type(expected) is bool and type(observed) is bool, "IMAGE_STATE_INVALID")
            verify_order(proof, store)
    return case


def build_dataset(manifest, cases, review, splits, out, private_values=()):
    require(review["cases_sha256"] == digest(cases), "REVIEW_STALE")
    require(review["manifest_sha256"] == digest(manifest), "SOURCE_REVIEW_STALE")
    require(review["reviewer_kind"] in {"agent", "human"}, "REVIEWER_INVALID")
    require(all(review.get(k) is True for k in CHECKS), "REVIEW_INCOMPLETE")
    store = EvidenceStore(manifest["sources"])
    # 전체 원본의 무결성을 먼저 확인해 사용하지 않은 근거도 검수 버전에 고정한다.
    for key in store.sources:
        store.raw(key)
    accepted, receipts, rejected, seen, groups, examples = [], [], [], set(), {}, set()
    for index, case in enumerate(cases):
        try:
            require(case["id"] not in seen, "DUPLICATE_CASE")
            seen.add(case["id"])
            split = splits[case["site_family"]]
            require(split in {"train", "dev", "test"}, "SPLIT_INVALID")
            group = case["group_id"]
            require(group not in groups or groups[group] == split, "GROUP_SPLIT_LEAK")
            groups[group] = split
            validate_case(case, store, manifest["bindings"], private_values)
            signature = digest({"task": case["task"], "input": case["input"], "target": case["target"]})
            require(signature not in examples, "DUPLICATE_EXAMPLE")
            examples.add(signature)
            provenance = {
                "readback_stage": case["proof"].get("readback_stage"),
                "verification_level": case["proof"].get("level"),
                "comparison_mode": case["proof"].get("mode"),
                "persistence_mode": case["proof"].get("persistence_mode", "save_event")
                if "readback_stage" in case["proof"]
                else None,
            }
            if case["task"] == "persisted_result":
                # 저장 여부는 원본 값을 직접 비교한다. 정답 플래그를 모델 입력에 넣지 않는다.
                receipts.append(
                    {
                        "id": case["id"],
                        "category": case["category"],
                        "site_family": case["site_family"],
                        "group_id": group,
                        "origin": case["origin"],
                        "split": split,
                        "case_sha256": digest(case),
                        "result": case["target"],
                        **provenance,
                    }
                )
                continue
            accepted.append(
                {
                    "id": case["id"],
                    "task": case["task"],
                    "category": case["category"],
                    "site_family": case["site_family"],
                    "group_id": group,
                    "origin": case["origin"],
                    "split": split,
                    "reviewer_kind": review["reviewer_kind"],
                    "case_sha256": digest(case),
                    **provenance,
                    "messages": [
                        {
                            "role": "system",
                            "content": "문항·승인 자료와 필드의 대응·저장 결과를 판단한다. 미확인 사실을 만들지 않고 자료 참조를 사용한다. 최종 제출은 하지 않는다. 지정 과제의 JSON만 반환한다.",
                        },
                        {
                            "role": "user",
                            "content": json.dumps({"task": case["task"], **case["input"]}, ensure_ascii=False),
                        },
                        {"role": "assistant", "content": json.dumps(case["target"], ensure_ascii=False)},
                    ],
                }
            )
        except (KeyError, TypeError, ValueError, IndexError) as exc:
            code = str(exc) if re.fullmatch(r"[A-Z_]+", str(exc)) else "CASE_INVALID"
            rejected.append({"index": index, "code": code})
    folder = private_destination(out)
    folder.mkdir(parents=True, exist_ok=False)
    for split in ["train", "dev", "test"]:
        rows = [r for r in accepted if r["split"] == split]
        (folder / f"{split}.jsonl").write_text(
            "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8"
        )
    (folder / "verification-receipts.jsonl").write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in receipts), encoding="utf-8"
    )
    report = {
        "schema_version": VERSION,
        "cases_sha256": digest(cases),
        "manifest_sha256": digest(manifest),
        "accepted": len(accepted) + len(receipts),
        "training_examples": len(accepted),
        "verification_receipts": len(receipts),
        "rejected": rejected,
        "sources_verified": len(store.sources),
        "tasks": dict(Counter(r["task"] for r in accepted)),
        "categories": dict(Counter(r["category"] for r in accepted)),
        "splits": dict(Counter(r["split"] for r in accepted)),
        "groups": len({r["group_id"] for r in accepted + receipts}),
        "attempted_groups": len(groups),
        "origins": dict(Counter(r["origin"] for r in accepted)),
        "human_gold": review["reviewer_kind"] == "human",
        "training_executed": False,
        "unobserved_categories": sorted(CATEGORIES - {r["category"] for r in accepted + receipts}),
        "training_unobserved_categories": sorted(CATEGORIES - {r["category"] for r in accepted}),
    }
    write_json(folder / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ["manifest", "cases", "review", "splits", "out"]:
        parser.add_argument("--" + key, required=True)
    parser.add_argument("--private-values", required=True, help="내보내기를 차단할 실제 개인 값의 로컬 JSON 배열")
    args = parser.parse_args()

    def load(path):
        return json.loads(Path(path).read_text(encoding="utf-8"))

    report = build_dataset(
        load(args.manifest), load(args.cases), load(args.review), load(args.splits), args.out, load(args.private_values)
    )
    print(json.dumps(report, ensure_ascii=False))
    return 2 if report["rejected"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
