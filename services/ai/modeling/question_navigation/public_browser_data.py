"""공개 Mind2Web train의 고정 버전 다운로드와 누출 없는 다음 행동 변환.

공개 원본은 실행하지 않는다. 변환본도 개인정보/과제 범위 검수 전에는 학습하지 않는다.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REVISION = "17ece8eb89862368edc0cc806acee6fca5163474"
REPOSITORY = "osunlp/Mind2Web"
BASE = f"https://huggingface.co/datasets/{REPOSITORY}"
MAX_FILE_BYTES = 750_000_000


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def write_json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")


def validate_entry(entry: dict) -> tuple[str, int, str]:
    path = entry["path"]
    if not re.fullmatch(r"data/train/train_\d+\.json", path):
        raise ValueError("공식 train JSON만 허용")
    size, sha = entry["size"], entry["lfs"]["oid"]
    if not isinstance(size, int) or not 0 < size <= MAX_FILE_BYTES:
        raise ValueError("다운로드 크기 한도 초과")
    if not re.fullmatch(r"[0-9a-f]{64}", sha) or entry["lfs"]["size"] != size:
        raise ValueError("LFS 해시/크기 누락")
    return path, size, sha


def download(entry: dict, out: Path) -> dict:
    path, size, sha = validate_entry(entry)
    dest = out / Path(path).name
    receipt = {"path": path, "sha256": sha, "size": size}
    if dest.exists():
        if dest.stat().st_size != size or digest(dest) != sha:
            raise ValueError(f"기존 원본 무결성 불일치: {dest.name}")
        return receipt
    partial = dest.with_suffix(".partial")
    # 중단된 파일은 보존하고 새 실행이 임의로 덮어쓰지 않는다.
    with urllib.request.urlopen(f"{BASE}/resolve/{REVISION}/{path}", timeout=60) as response:
        count = 0
        with partial.open("xb") as stream:
            for chunk in iter(lambda: response.read(1024 * 1024), b""):
                count += len(chunk)
                if count > size:
                    raise ValueError("원격 선언 크기 초과")
                stream.write(chunk)
    if partial.stat().st_size != size or digest(partial) != sha:
        raise ValueError(f"다운로드 해시 불일치: {dest.name}")
    partial.rename(dest)
    return receipt


def acquire(out: Path, limit: int | None = None) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    tree_url = f"https://huggingface.co/api/datasets/{REPOSITORY}/tree/{REVISION}/data/train"
    with urllib.request.urlopen(tree_url, timeout=30) as response:
        entries = json.load(response)
    entries = sorted(entries, key=lambda x: int(re.search(r"(\d+)\.json$", x["path"])[1]))
    if limit is not None:
        entries = entries[:limit]
    for entry in entries:
        validate_entry(entry)
    write_json(out / "source-tree.json", entries)
    with urllib.request.urlopen(f"{BASE}/raw/{REVISION}/README.md", timeout=30) as response:
        (out / "SOURCE-README.md").write_bytes(response.read())
    with ThreadPoolExecutor(max_workers=3) as pool:
        receipts = list(pool.map(lambda entry: download(entry, out), entries))
    manifest = {"repository": REPOSITORY, "revision": REVISION, "license": "CC-BY-4.0",
                "split": "train", "files": receipts,
                "attribution": "Deng et al., Mind2Web: Towards a Generalist Agent for the Web (2023)",
                "source_card_sha256": digest(out / "SOURCE-README.md"),
                "training_status": "not_reviewed"}
    write_json(out / "manifest.json", manifest)
    return {"files": len(receipts), "bytes": sum(x["size"] for x in receipts)}


def convert_task(task: dict) -> tuple[list[dict], Counter]:
    """입력에는 현재 target, operation, pos/neg 표시, 미래 행동을 넣지 않는다."""
    rows, rejected = [], Counter()
    actions = task["actions"]
    history = task["action_reprs"]
    if len(history) != len(actions):
        return [], Counter({"history_length_mismatch": len(actions)})
    for index, action in enumerate(actions):
        operation = action["operation"]
        if operation["op"] not in {"CLICK", "TYPE", "SELECT"}:
            rejected["unsupported_operation"] += 1
            continue
        # 원본 HOVER/ENTER를 CLICK 정답으로 바꾸지 않는다.
        if operation.get("original_op", operation["op"]) != operation["op"]:
            rejected["original_operation_differs"] += 1
            continue
        targets = [str(x["backend_node_id"]) for x in action["pos_candidates"]
                   if x.get("is_original_target")]
        if len(targets) != 1:
            rejected["original_target_missing_or_ambiguous"] += 1
            continue
        html = action["cleaned_html"]
        if not re.search(r'backend_node_id=[\"\x27]' + re.escape(targets[0]) + r'[\"\x27]', html):
            rejected["target_not_in_observation"] += 1
            continue
        rows.append({
            "schema_version": "public-browser-step.v1", "source": REPOSITORY,
            "source_revision": REVISION, "source_split": "train",
            "task_id": task["annotation_id"], "step_index": index,
            "action_uid": action["action_uid"], "website": task["website"],
            "input": {"goal": task["confirmed_task"], "history": history[:index],
                      "observation": {"kind": "pre_action_html", "html": html}},
            "target": {"operation": operation["op"], "node_id": targets[0],
                       "value": operation.get("value", "")},
            "verification": "source_annotation_only",
            "training_status": "quarantine_requires_content_review",
        })
    return rows, rejected


def convert(source: Path, out: Path) -> dict:
    manifest = json.loads((source / "manifest.json").read_text(encoding="utf-8"))
    if (manifest["revision"], manifest["repository"], manifest["split"]) != (REVISION, REPOSITORY, "train"):
        raise ValueError("고정 공식 train manifest만 허용")
    out.mkdir(parents=True, exist_ok=False)
    totals, rejected, operations, websites = Counter(), Counter(), Counter(), set()
    seen_tasks, seen_actions = set(), set()
    with (out / "quarantine.jsonl").open("x", encoding="utf-8") as stream:
        for entry in manifest["files"]:
            path = source / Path(entry["path"]).name
            if not re.fullmatch(r"data/train/train_\d+\.json", entry["path"]):
                raise ValueError("train 외 파일")
            if path.stat().st_size != entry["size"] or digest(path) != entry["sha256"]:
                raise ValueError("원본 해시 불일치")
            tasks = json.loads(path.read_text(encoding="utf-8"))
            for task in tasks:
                task_id = task["annotation_id"]
                if task_id in seen_tasks:
                    raise ValueError("작업 중복")
                seen_tasks.add(task_id)
                totals["tasks"] += 1
                websites.add(task["website"])
                totals["source_actions"] += len(task["actions"])
                rows, errors = convert_task(task)
                rejected.update(errors)
                for row in rows:
                    if row["action_uid"] in seen_actions:
                        raise ValueError("행동 중복")
                    seen_actions.add(row["action_uid"])
                    stream.write(json.dumps(row, ensure_ascii=False) + "\n")
                    operations[row["target"]["operation"]] += 1
                    totals["converted_actions"] += 1
    report = {**totals, "websites": len(websites), "operations": dict(operations),
              "rejected": dict(rejected), "training_ready": 0, "model_runs": 0,
              "source_manifest_sha256": digest(source / "manifest.json"),
              "output_sha256": digest(out / "quarantine.jsonl"),
              "scope": "DOM supervision; not screenshot actions or verified save outcomes"}
    write_json(out / "report.json", report)
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["download", "convert"])
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--limit", type=int)
    args = parser.parse_args()
    result = acquire(args.out, args.limit) if args.mode == "download" else convert(args.source, args.out)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
