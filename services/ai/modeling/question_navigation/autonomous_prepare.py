"""로그인 없는 시연 수집·재실행 검수·GPU 학습용 분리 포장을 한 번에 수행한다."""

from __future__ import annotations

import argparse
import json
import time
import zipfile
from pathlib import Path

from modeling.question_navigation.local_form_lab import LAYOUT_PROFILES, validate_layout_profile
from modeling.question_navigation.local_form_lab import run as collect
from modeling.question_navigation.public_browser_data import digest, write_json
from modeling.question_navigation.visual_action_dataset import build
from modeling.question_navigation.visual_action_extend import extend
from modeling.question_navigation.visual_action_train import load_rows


def training_package(source: Path, destination: Path) -> dict:
    """검증된 train/dev와 그 화면만 담는다. 시험 원문은 GPU 학습 전송에서 제외한다."""
    rows = {split: load_rows(source, split) for split in ("train", "dev")}
    if {r["episode"] for r in rows["train"]} & {r["episode"] for r in rows["dev"]}:
        raise ValueError("학습/검증 사례 중복")
    paths = {"report.json", "train.jsonl", "dev.jsonl"}
    for split_rows in rows.values():
        for row in split_rows:
            for message in row["messages"]:
                if isinstance(message["content"], list):
                    paths.update(part["image"] for part in message["content"] if part["type"] == "image")
    with zipfile.ZipFile(destination, "x", zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(paths):
            archive.write(source / name, "data/" + Path(name).as_posix())
    return {"file": destination.name, "sha256": digest(destination), "size": destination.stat().st_size,
            "files": len(paths), "counts": {s: len(v) for s, v in rows.items()}, "test_included": False}


def prepare(out: Path, prompt_source: Path, variants: int = 4, layout_seed: int | None = None, *,
            training_only: bool = False, binary_attachments: bool = False,
            baseline: Path | None = None, exclusions: list[Path] = (), layout_profile: str = "standard") -> dict:
    # 기존 자료·분할을 덮어쓰거나 합성 변형을 새 플랫폼으로 세지 않는다.
    if training_only != (baseline is not None) or exclusions and baseline is None:
        raise ValueError("학습 전용 확대에는 고정 평가 자료를 가진 baseline 필요")
    validate_layout_profile(layout_profile, training_only, layout_seed)
    out.mkdir(parents=True, exist_ok=False)
    state = {"status": "collecting", "variants": variants, "layout_seed": layout_seed,
             "synthetic_only": True, "independent_real_platforms": 0, "gpu_used": False,
             "production_ready": False, "prompt_source_sha256": digest(prompt_source)}
    state.update(training_only=training_only, binary_attachments=binary_attachments, layout_profile=layout_profile)
    started = time.monotonic()
    try:
        write_json(out / "cycle.json", state)
        source = collect(out / "source", variants, layout_seed, training_only=training_only,
                         binary_attachments=binary_attachments, layout_profile=layout_profile)
        if source["verified_episodes"] != source["episodes"]:
            raise ValueError("전체 시연 검증 미완료")
        state.update(status="replaying", verified_episodes=source["verified_episodes"])
        write_json(out / "cycle.json", state)
        data = build(out / "source", out / "visual-data", prompt_source)
        training_source = out / "visual-data"
        if training_only:
            combined = extend(baseline, [training_source], out / "training-data", exclusions)
            training_source = out / "training-data"
            state.update(added_train_examples=combined["added_train_examples"],
                         duplicates_excluded=combined["duplicates_excluded"],
                         evaluation_preserved_byte_for_byte=combined["evaluation_preserved_byte_for_byte"])
        state.update(status="packaging", examples=data["examples"], counts=data["counts"],
                     data_report_sha256=digest(out / "visual-data" / "report.json"))
        write_json(out / "cycle.json", state)
        state["training_package"] = training_package(training_source, out / "training-input.zip")
        state.update(status="prepared", elapsed_seconds=round(time.monotonic() - started, 3))
        write_json(out / "cycle.json", state)
        return state
    except Exception as exc:
        state.update(status="failed", error_type=type(exc).__name__, error=str(exc))
        write_json(out / "cycle.json", state)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--prompt-source", type=Path, required=True)
    parser.add_argument("--variants", type=int, choices=range(1, 31), default=4)
    parser.add_argument("--layout-seed", type=int)
    parser.add_argument("--layout-profile", choices=LAYOUT_PROFILES, default="standard")
    parser.add_argument("--training-only", action="store_true")
    parser.add_argument("--binary-attachments", action="store_true")
    parser.add_argument("--baseline", type=Path, help="dev/test를 그대로 유지할 기존 모델 자료")
    parser.add_argument("--exclude", type=Path, action="append", default=[], help="이미 확보한 자료의 중복 제외 근거")
    args = parser.parse_args()
    print(json.dumps(prepare(args.out, args.prompt_source, args.variants, args.layout_seed,
                            training_only=args.training_only, binary_attachments=args.binary_attachments,
                            baseline=args.baseline, exclusions=args.exclude,
                            layout_profile=args.layout_profile), ensure_ascii=False))


if __name__ == "__main__":
    main()
