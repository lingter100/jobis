"""허용된 한 동작만 현재 요소·승인 자료로 실행한다. 최종 제출 도구는 없다."""

import re

from .dom import META, origin, signature
from .file_purpose import validate_file_purpose

ACTIONS = {"fill", "select", "check", "upload", "next", "add_row", "save_draft", "needs_user_input", "done"}


def validate_action(action, snapshot):
    if not isinstance(action, dict) or set(action) != {"snapshot_id", "action", "field_ref", "material_ref", "reason"}:
        raise ValueError("ACTION_SCHEMA_INVALID")
    if action["snapshot_id"] != snapshot.data["snapshot_id"] or snapshot.used:
        raise ValueError("STALE_OBSERVATION")
    if action["action"] not in ACTIONS or not isinstance(action["reason"], str) or len(action["reason"]) > 600:
        raise ValueError("ACTION_NOT_ALLOWED")
    if action["action"] in {"needs_user_input", "done"}:
        if action["field_ref"] is not None or action["material_ref"] is not None:
            raise ValueError("TERMINAL_ARGUMENT_INVALID")
    elif action["field_ref"] not in snapshot.handles:
        raise ValueError("FIELD_UNKNOWN")
    if action["action"] in {"fill", "select", "check", "upload"}:
        if not isinstance(action["material_ref"], str):
            raise ValueError("MATERIAL_REQUIRED")
    elif action["material_ref"] is not None:
        raise ValueError("UNEXPECTED_MATERIAL")


def execute(page, snapshot, action, materials, allowed_origins):
    validate_action(action, snapshot)
    operation = action["action"]
    if origin(page.url) not in allowed_origins or page.url != snapshot.data["url"]:
        raise ValueError("PAGE_CHANGED")
    if snapshot.data["unread_reasons"] and operation != "needs_user_input":
        raise ValueError("OBSERVATION_INCOMPLETE")
    if operation in {"needs_user_input", "done"}:
        snapshot.used = True
        return {"action": operation, "verified": False, "reason": action["reason"]}
    ref = action["field_ref"]
    row = next(r for r in snapshot.data["elements"] if r["ref"] == ref)
    handle = snapshot.handles[ref]
    frame, url = snapshot.urls[ref]
    if frame.url != url or not handle.evaluate("e=>e.isConnected") or not handle.is_visible():
        raise ValueError("ELEMENT_CHANGED")
    current = handle.evaluate(META)
    if signature(current) != signature(row):
        raise ValueError("FIELD_METADATA_CHANGED")
    state = handle.evaluate("e=>e.isContentEditable?e.innerText:(e.type==='file'?[...e.files].map(f=>[f.name,f.size]):e.value)")
    if state != snapshot.states[ref] or current["checked"] != row["checked"]:
        raise ValueError("FIELD_VALUE_CHANGED")
    if operation in {"next", "add_row", "save_draft"}:
        if row["kind"] != "button" or row.get("allowed_action") != operation or row["type"] == "submit":
            raise ValueError("BUTTON_EFFECT_UNVERIFIED")
        snapshot.used = True
        handle.click(timeout=5000)
        return {"action": operation, "label": row["label"], "verified": False}
    material = materials.verify(action["material_ref"])
    if re.search(r"개인정보|약관|동의|서약|consent", row["label"] + row["group"], re.IGNORECASE):
        raise ValueError("CONSENT_REQUIRES_USER")
    if operation == "upload":
        if row["kind"] != "file" or material.kind != "file":
            raise ValueError("MATERIAL_KIND_MISMATCH")
        accepts = [x.strip().lower() for x in row["accept"].split(",") if x.strip()]
        suffix = material.path.suffix.lower()
        media = material.media_type or "application/octet-stream"
        if accepts and not any(x == suffix or x == media or (x.endswith("/*") and media.startswith(x[:-1])) for x in accepts):
            raise ValueError("FILE_TYPE_NOT_ALLOWED")
        validate_file_purpose(row, material.catalog())
        limit = re.search(r"(?:최대|이하|up to)\s*(\d+)\s*(KB|MB)", row["description"], re.IGNORECASE)
        if limit and material.path.stat().st_size > int(limit[1]) * (1024 if limit[2].upper() == "KB" else 1024**2):
            raise ValueError("FILE_SIZE_NOT_ALLOWED")
        if state:
            raise ValueError("EXISTING_FILE_REQUIRES_REVIEW")
        snapshot.used = True
        handle.set_input_files(str(material.path), timeout=5000)
        actual = handle.evaluate("e=>[...e.files].map(f=>({name:f.name,size:f.size}))")
        if actual != [{"name": material.path.name, "size": material.path.stat().st_size}]:
            raise ValueError("UPLOAD_INPUT_MISMATCH")
    elif operation == "check":
        if row["kind"] not in {"checkbox", "radio"} or material.kind != "profile" or not isinstance(material.value, bool):
            raise ValueError("CHECK_VALUE_INVALID")
        snapshot.used = True
        handle.set_checked(material.value, timeout=5000)
        if handle.is_checked() != material.value:
            raise ValueError("CHECK_MISMATCH")
    else:
        expected_kind = "answer" if row["kind"] in {"textarea", "editor"} else "profile"
        if material.kind != expected_kind or not isinstance(material.value, str):
            raise ValueError("MATERIAL_KIND_MISMATCH")
        if operation == "fill" and row["kind"] not in {"text", "textarea", "editor"}:
            raise ValueError("CONTROL_KIND_MISMATCH")
        if operation == "select" and row["kind"] != "select":
            raise ValueError("CONTROL_KIND_MISMATCH")
        if state and state != material.value:
            raise ValueError("EXISTING_VALUE_REQUIRES_REVIEW")
        limit = row["max_length"]
        if limit is not None and len(material.value.encode("utf-16-le")) // 2 > limit:
            raise ValueError("LENGTH_EXCEEDED")
        snapshot.used = True
        if operation == "select":
            choices = [x for x in row["options"] if x["label"] == material.value and not x["disabled"]]
            if len(choices) != 1:
                raise ValueError("OPTION_AMBIGUOUS_OR_MISSING")
            handle.select_option(label=material.value, timeout=5000)
            actual = handle.evaluate("e=>e.selectedOptions[0]?.label")
        else:
            handle.fill(material.value, timeout=5000)
            actual = handle.evaluate("e=>e.isContentEditable?e.innerText:e.value")
        if actual != material.value:
            raise ValueError("EXACT_FILL_MISMATCH")
    return {"action": operation, "label": row["label"], "material_ref": material.ref,
            "sha256": material.sha256, "verified": True}
