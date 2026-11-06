"""같은 사례의 배치 증강을 묶어 사례별 한 시연을 고르는 CPU 학습 자료 조합기."""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from collections import Counter, defaultdict
from pathlib import Path

from modeling.question_navigation.public_browser_data import digest, write_json
from modeling.question_navigation.visual_action_train import load_rows


def build(sources: list[Path], out: Path, seed: int = 214) -> dict:
    groups = defaultdict(dict)
    splits, evidence, prompts, manifests = {}, {}, set(), set()
    for source in sources:
        batch = source.parent.name if source.name == "visual-data" else source.name
        if batch in evidence:
            raise ValueError("중복 자료 묶음 이름")
        report = json.loads((source / "report.json").read_text(encoding="utf-8"))
        prompts.add(report["prompt_sha256"])
        manifests.add(report["split_sha256"])
        evidence[batch] = {"report_sha256": digest(source / "report.json"), "counts": report["counts"]}
        for split in ("train", "dev", "test"):
            rows = load_rows(source, split)
            if len(rows) != report["counts"][split]:
                raise ValueError("분할 건수 불일치")
            for row in rows:
                episode = row["episode"]
                if episode in splits and splits[episode] != split:
                    raise ValueError("원래 사례의 분할 누출")
                splits[episode] = split
                groups[episode].setdefault(batch, []).append((source, row))
    if len(prompts) != 1 or len(manifests) != 1:
        raise ValueError("프롬프트/분할 계약 불일치")
    selected = {}
    for episode, candidates in groups.items():
        # 행 단위로 섞지 않고 성공 시연 전체를 선택한다. 평가 성적을 선택에 쓰지 않는다.
        selected[episode] = min(candidates, key=lambda batch: hashlib.sha256(
            f"{seed}:{episode}:{batch}".encode()).hexdigest())
    out.mkdir(parents=True, exist_ok=False)
    (out / "images").mkdir()
    outputs, ids = [], set()
    for episode in sorted(selected):
        batch = selected[episode]
        for source, original in groups[episode][batch]:
            row = json.loads(json.dumps(original))
            row["source_id"] = row["id"]
            row["source_batch"] = batch
            row["id"] = batch + "::" + row["id"]
            if row["id"] in ids:
                raise ValueError("중복 행동 식별자")
            ids.add(row["id"])
            for message in row["messages"]:
                if isinstance(message["content"], list):
                    for part in message["content"]:
                        if part["type"] == "image":
                            target = Path("images") / (row["image_sha256"] + ".png")
                            if not (out / target).exists():
                                shutil.copyfile(source / part["image"], out / target)
                            part["image"] = target.as_posix()
            outputs.append(row)
    counts = Counter(row["split"] for row in outputs)
    for split in ("train", "dev", "test"):
        with (out / (split + ".jsonl")).open("w", encoding="utf-8", newline="\n") as handle:
            for row in outputs:
                if row["split"] == split:
                    handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    report = {"schema_version": "visual-action-training.v1", "synthetic_only": True,
              "replay_verified": True, "selection": "one_complete_demonstration_per_original_case",
              "seed": seed, "examples": len(outputs), "counts": dict(counts),
              "original_cases": len(selected), "case_counts": dict(Counter(splits.values())),
              "sources": dict(sorted(evidence.items())), "selected": dict(sorted(selected.items())),
              "prompt_sha256": next(iter(prompts)), "split_sha256": next(iter(manifests)),
              "data_sha256": {s: digest(out / (s + ".jsonl")) for s in ("train", "dev", "test")},
              "independent_real_platforms": 0, "test_used_for_selection": False}
    write_json(out / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, action="append", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--seed", type=int, default=214)
    args = parser.parse_args()
    report = build(args.source, args.out, args.seed)
    print(json.dumps({k: v for k, v in report.items() if k not in {"sources", "selected"}}, ensure_ascii=False))


if __name__ == "__main__":
    main()
