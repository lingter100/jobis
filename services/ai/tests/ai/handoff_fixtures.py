"""인계 파일 시험용 생성기. 합성 자료 전용이며 운영 실행 기록을 생성하지 않는다."""

import copy
import hashlib
import json
from pathlib import Path

from conftest import canonical, digest, refresh


def write_file(root, path, data):
    target = root / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return {"path": path, "sha256": hashlib.sha256(data).hexdigest(), "size_bytes": len(data)}


def write_json(root, path, value):
    return write_file(root, path, json.dumps(value, ensure_ascii=False).encode("utf-8"))


def save_manifest(root, manifest):
    write_json(root, "manifest.json", manifest)


def write_handoff(tmp_path: Path, cases, *, data_kind="synthetic", image_bytes=None):
    root = tmp_path / "bundle"
    root.mkdir(parents=True)
    prompt = "합성 계약 예시 프롬프트\n"
    schema = {"type": "object", "description": "실제 모델 생성 스키마가 아닌 합성 시험"}
    samples, requests = [], []
    cases = copy.deepcopy(cases)
    for i, case in enumerate(cases):
        record, request, receipt = case
        request["expected_artifact"].update(prompt_sha256=digest(prompt), schema_sha256=canonical(schema))
        refresh(case)
        images = []
        for image in request["snapshot"]["images"]:
            content = (image_bytes or {}).get(image["image_id"], b"synthetic image fixture")
            images.append(
                {
                    "image_id": image["image_id"],
                    "file": write_file(root, f"images/{i}-{image['image_id']}.bin", content),
                }
            )
        samples.append(
            {
                "request_id": request["request_id"],
                "snapshot": write_json(root, f"rows/{i}/snapshot.json", request["snapshot"]),
                "record": write_json(root, f"rows/{i}/record.json", record),
                "receipt": write_json(root, f"rows/{i}/receipt.json", receipt),
                "images": images,
            }
        )
        requests.append(request)
    manifest = {
        "bundle_version": "posting-handoff.v1",
        "bundle_id": "synthetic-bundle",
        "run_id": "synthetic-run",
        "data_kind": data_kind,
        "artifact": cases[0][1]["expected_artifact"],
        "artifact_files": {
            "prompt": write_file(root, "prompt.txt", prompt.encode("utf-8")),
            "schema": write_json(root, "schema.json", schema),
            "sampling": write_json(root, "sampling.json", cases[0][0]["sampling"]),
            "runtime_notes": write_json(root, "runtime.json", {"synthetic": True, "gpu_executed": False}),
        },
        "samples": samples,
    }
    save_manifest(root, manifest)
    registry = {"registry_version": "posting-requests.v1", "requests": requests}
    registry_path = tmp_path / "requests.json"
    registry_path.write_text(json.dumps(registry, ensure_ascii=False), encoding="utf-8")
    return root, manifest, registry, registry_path
