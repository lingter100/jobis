"""CPU 인계 검수 CLI. 기존 인계 파일과 보고서를 덮어쓰지 않는다."""

import argparse
import json
import sys
from pathlib import Path

from pydantic import ValidationError

from .handoff_bundle import BundleError, json_object, load_bundle, read_bounded
from .handoff_review import RequestRegistry, review_bundle
from .unbound_review import review_unbound_bundle


def _report_path(path: Path, bundle: Path, registry_path: Path | None):
    resolved = path.resolve()
    if (registry_path is not None and resolved == registry_path.resolve()) or resolved.is_relative_to(bundle.resolve()):
        raise BundleError("UNSAFE_REPORT_PATH", "report")
    if path.exists() or path.is_symlink():
        raise BundleError("REPORT_ALREADY_EXISTS", "report")
    if not path.parent.is_dir():
        raise BundleError("REPORT_PARENT_MISSING", "report")
    return resolved


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="v3 인계 자료의 CPU 검수. GPU·학습·서비스 저장 없음.")
    parser.add_argument("--bundle", required=True, type=Path, help="동결된 인계 폴더")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--requests", type=Path, help="인계 폴더 밖의 신뢰 요청 목록 JSON")
    mode.add_argument("--unbound", action="store_true", help="실행 원장 없는 자료 검수; 서비스 후보 생성 금지")
    parser.add_argument("--report", required=True, type=Path, help="새 비공개 JSON 보고서 경로(덮어쓰기 금지)")
    parser.add_argument("--allow-synthetic", action="store_true", help="합성 계약 시험에만 지정")
    args = parser.parse_args(argv)
    try:
        output = _report_path(args.report, args.bundle, args.requests)
    except (BundleError, OSError, ValueError) as exc:
        code = exc.code if isinstance(exc, BundleError) else "INVALID_REPORT_PATH"
        print(json.dumps({"error": code}), file=sys.stderr)
        return 1
    try:
        if args.unbound:
            bundle = load_bundle(args.bundle, allow_unbound=True)
            report = review_unbound_bundle(bundle, allow_synthetic=args.allow_synthetic)
        else:
            if args.requests.resolve().is_relative_to(args.bundle.resolve()):
                raise BundleError("REQUEST_REGISTRY_INSIDE_BUNDLE", "requests")
            registry = RequestRegistry.model_validate(
                json_object(read_bounded(args.requests, 16_000_000, "requests"), "requests")
            )
            bundle = load_bundle(args.bundle)
            report = review_bundle(bundle, registry, allow_synthetic=args.allow_synthetic)
        exit_code = 2 if report["needs_attention"] else 0
    except (BundleError, ValidationError, OSError, ValueError, RecursionError) as exc:
        report = {
            "report_version": "posting-handoff-review.v1",
            "mode": "unbound_cpu_review" if args.unbound else "offline_cpu_review",
            "needs_attention": True,
            "rows": [],
            "counts": {},
            "issues": [
                {
                    "code": exc.code if isinstance(exc, BundleError) else "INVALID_REQUEST_REGISTRY",
                    "path": exc.path if isinstance(exc, BundleError) else "requests",
                    "severity": "error",
                }
            ],
            "publication_allowed": False,
            "training_allowed": False,
            "persisted_to_service": False,
        }
        exit_code = 1
    try:
        # x 모드는 존재하는 보고서를 경쟁 상황에서도 덮어쓰지 않는다. 저장 실패 파일은 보존한다.
        with output.open("x", encoding="utf-8") as stream:
            json.dump(report, stream, ensure_ascii=False, indent=2, allow_nan=False)
            stream.write("\n")
    except (OSError, ValueError):
        print(json.dumps({"error": "REPORT_WRITE_FAILED"}), file=sys.stderr)
        return 1
    print(
        json.dumps(
            {"needs_attention": report["needs_attention"], "counts": report["counts"], "issues": report["issues"]},
            ensure_ascii=False,
        )
    )
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
