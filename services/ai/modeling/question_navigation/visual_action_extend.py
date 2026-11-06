"""고정 dev/test 원문을 보존하며 검증된 학습 행동만 중복 없이 추가한다."""

from __future__ import annotations

import argparse
import json
import shutil
from collections import Counter
from pathlib import Path

from modeling.question_navigation.miniwob_action_dataset import fingerprint
from modeling.question_navigation.public_browser_data import digest, write_json
from modeling.question_navigation.visual_action_train import load_rows


def read_split(root: Path, split: str) -> list[dict]:
    report = json.loads((root / "report.json").read_text(encoding="utf-8"))
    path = root / (split + ".jsonl")
    if report["counts"].get(split, 0) == 0:
        if not report["synthetic_only"] or not report["replay_verified"] or path.read_bytes() != b"" or digest(path) != report["data_sha256"][split]:
            raise ValueError("빈 분할 계약 불일치")
        return []
    rows = load_rows(root, split)
    if len(rows) != report["counts"][split]:
        raise ValueError("분할 건수 불일치")
    return rows


def images(row: dict):
    for message in row["messages"]:
        if isinstance(message["content"], list):
            yield from (part for part in message["content"] if part["type"] == "image")


def extend(baseline: Path, additions: list[Path], out: Path, exclusions: list[Path] = ()) -> dict:
    original = json.loads((baseline / "report.json").read_text(encoding="utf-8"))
    base = {split: read_split(baseline, split) for split in ("train", "dev", "test")}
    if (baseline / "train.jsonl").read_bytes() and not (baseline / "train.jsonl").read_bytes().endswith(b"\n"):
        raise ValueError("기준 학습 파일의 줄 경계 불일치")
    for rows in base.values():
        for row in rows:
            for part in images(row):
                if Path(part["image"]).is_absolute() or ".." in Path(part["image"]).parts:
                    raise ValueError("기준 화면은 이동 가능한 상대 경로만 허용")
    seen, assigned = {}, {}
    for root in [baseline, *exclusions]:
        for split in ("train", "dev", "test"):
            for row in read_split(root, split):
                episode, key = row["episode"], fingerprint(row)
                if episode in assigned and assigned[episode] != split:
                    raise ValueError("기존 자료의 사례 분할 누출")
                if key in seen and seen[key]["split"] != split:
                    raise ValueError("기존 모델 예제 분할 누출")
                assigned[episode] = split
                seen.setdefault(key, {"split": split, "id": row["id"], "source": root.name})
    kept, duplicates, sources = [], [], []
    batches = set()
    for root in additions:
        batch = root.name
        if batch in batches:
            raise ValueError("중복 추가 묶음 이름")
        batches.add(batch)
        report = json.loads((root / "report.json").read_text(encoding="utf-8"))
        if report["prompt_sha256"] != original["prompt_sha256"]:
            raise ValueError("모델 프롬프트 계약 불일치")
        if read_split(root, "dev") or read_split(root, "test"):
            raise ValueError("추가 자료는 train만 허용")
        rows = read_split(root, "train")
        sources.append({"batch": batch, "report_sha256": digest(root / "report.json"), "rows": len(rows)})
        for row in rows:
            if assigned.get(row["episode"], "train") != "train":
                raise ValueError("고정 평가 사례를 학습에 추가할 수 없음")
            key = fingerprint(row)
            if key in seen:
                if seen[key]["split"] != "train":
                    raise ValueError("고정 평가 모델 예제를 학습에 추가할 수 없음")
                duplicates.append({"source": batch, "id": row["id"], "duplicate_of": seen[key], "sha256": key})
                continue
            seen[key] = {"split": "train", "id": row["id"], "source": batch}
            assigned[row["episode"]] = "train"
            kept.append((root, row))
    out.mkdir(parents=True, exist_ok=False)
    for name in ("split-manifest.json", "system-prompt.txt", "LICENSE-source.txt"):
        if (baseline / name).exists():
            shutil.copyfile(baseline / name, out / name)
    # 평가 JSONL은 재직렬화하지 않아 바이트 단위로 그대로 유지한다.
    for split in ("train", "dev", "test"):
        shutil.copyfile(baseline / (split + ".jsonl"), out / (split + ".jsonl"))
        for row in base[split]:
            for part in images(row):
                target = out / part["image"]
                target.parent.mkdir(parents=True, exist_ok=True)
                if not target.exists():
                    shutil.copyfile(baseline / part["image"], target)
    ids = {row["id"] for rows in base.values() for row in rows}
    with (out / "train.jsonl").open("a", encoding="utf-8", newline="\n") as handle:
        for source, original_row in kept:
            row = json.loads(json.dumps(original_row))
            row["source_id"], row["source_batch"] = row["id"], source.name
            row["id"] = source.name + "::" + row["id"]
            if row["id"] in ids:
                raise ValueError("추가 행동 식별자 충돌")
            ids.add(row["id"])
            for part in images(row):
                target = Path("extension-images") / (row["image_sha256"] + ".png")
                (out / target).parent.mkdir(parents=True, exist_ok=True)
                if not (out / target).exists():
                    shutil.copyfile(source / part["image"], out / target)
                part["image"] = target.as_posix()
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    counts = {s: len(rows) + (len(kept) if s == "train" else 0) for s, rows in base.items()}
    # 기준 분할 정책과 실제 확대 묶음의 사례 목록을 구분한다.
    case_splits = {row["episode"]: split for split, rows in base.items() for row in rows}
    case_splits.update({row["episode"]: "train" for _, row in kept})
    write_json(out / "case-splits.json", dict(sorted(case_splits.items())))
    report = {"schema_version": "visual-action-training.v1", "synthetic_only": True, "replay_verified": True,
              "counts": counts, "examples": sum(counts.values()), "added_train_examples": len(kept),
              "added_original_cases": len({row["episode"] for _, row in kept} - {row["episode"] for row in base["train"]}),
              "candidate_cases": len({row["episode"] for _, row in kept}), "sources": sources,
              "baseline_report_sha256": digest(baseline / "report.json"),
              "exclusion_reports": [{"batch": p.name, "sha256": digest(p / "report.json")} for p in exclusions],
              "duplicates_excluded": len(duplicates), "duplicates_by_batch": dict(Counter(r["source"] for r in duplicates)),
              "prompt_sha256": original["prompt_sha256"], "split_sha256": original["split_sha256"],
              "case_splits_sha256": digest(out / "case-splits.json"),
              "data_sha256": {s: digest(out / (s + ".jsonl")) for s in counts},
              "independent_real_platforms": 0, "evaluation_preserved_byte_for_byte": True}
    for split in ("dev", "test"):
        if report["data_sha256"][split] != original["data_sha256"][split]:
            raise ValueError("고정 평가 자료 변경")
    write_json(out / "duplicate-exclusions.json", duplicates)
    write_json(out / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--addition", type=Path, action="append", required=True)
    parser.add_argument("--exclude", type=Path, action="append", default=[])
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    report = extend(args.baseline, args.addition, args.out, args.exclude)
    print(json.dumps({k: v for k, v in report.items() if k not in {"sources", "exclusion_reports"}}, ensure_ascii=False))


if __name__ == "__main__":
    main()
