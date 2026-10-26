"""python -m modeling.posting_extract: 기본 동작은 CPU 미리보기다."""

import argparse
import json
from pathlib import Path

from .dataset import build_dataset
from .teacher import execute_local, load_manifest, pending, read_records, run_fingerprint


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    build = commands.add_parser("build")
    build.add_argument("--data", type=Path, required=True)
    build.add_argument("--out", type=Path, required=True)
    build.add_argument("--reviews", type=Path)
    build.add_argument("--heldout-family", action="append", default=[])
    label = commands.add_parser("label")
    label.add_argument("--dataset", type=Path, required=True)
    label.add_argument("--config", type=Path, required=True)
    label.add_argument("--split", choices=["pilot", "dev", "train", "eval"], default="pilot")
    label.add_argument("--output", type=Path, required=True)
    label.add_argument("--execute-inference", action="store_true")
    label.add_argument("--repair-tail", action="store_true")
    args = parser.parse_args()
    if args.command == "build":
        result = build_dataset(args.data, args.out, args.reviews, args.heldout_family)
    else:
        config = json.loads(args.config.read_text(encoding="utf-8"))
        if args.execute_inference:
            result = {"attempted": execute_local(args.dataset, args.split, config, args.output, args.repair_tail)}
        else:
            items, manifest_sha = load_manifest(args.dataset, args.split)
            records = read_records(args.output)
            todo = pending(items, config, manifest_sha, records)
            result = {
                "mode": "dry_run_no_GPU",
                "run_sha256": run_fingerprint(config),
                "total": len(items),
                "pending": len(todo),
                "blocked": sum(bool(i["blocked_reasons"]) for i in todo),
                "eval_execution_disabled": args.split == "eval",
            }
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
