"""읽기 전용 평가표를 검사해 새 수용 기준 보고서를 남기는 CPU 명령."""

import argparse
import json
import sys
from pathlib import Path

from pydantic import ValidationError

from .acceptance_contract import Assessment
from .acceptance_gate import assess, collection_policy
from .handoff_bundle import BundleError, json_object, read_bounded
from .intake_contract import canonical_sha256


def main(argv=None):
    parser = argparse.ArgumentParser(description="서비스 품질 기준 대조. 모델 실행·학습·채택 승인 없음.")
    parser.add_argument("--assessment", type=Path, required=True)
    parser.add_argument("--policy", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        report_path = args.report.resolve()
        if args.report.is_symlink() or report_path.exists() or not report_path.parent.is_dir():
            raise ValueError("새 보고서 경로 필요")
        if report_path in {args.assessment.resolve(), args.policy.resolve()}:
            raise ValueError("입력 경로 보호")
    except (OSError, ValueError, RuntimeError):
        print('{"error":"UNSAFE_REPORT_PATH"}', file=sys.stderr)
        return 1
    try:
        raw = json_object(read_bounded(args.assessment, 16_000_000, "assessment"), "assessment")
        policy = json_object(read_bounded(args.policy, 2_000_000, "policy"), "policy")
        report = assess(Assessment.model_validate(raw), collection_policy(policy))
        report["source_policy_sha256"] = canonical_sha256(policy)
        code = 0 if report["decision"] == "eligible_for_manual_review" else 2
    except (BundleError, ValidationError, KeyError, TypeError, ValueError, OSError, RecursionError):
        # Pydantic 오류에는 입력값이 들어갈 수 있으므로 원문 예외를 로그로 내보내지 않는다.
        report = {
            "report_version": "posting-acceptance-report.v1",
            "decision": "invalid_input",
            "error": "INVALID_ASSESSMENT_OR_POLICY",
            "adoption_allowed": False,
            "publication_allowed": False,
            "training_allowed": False,
        }
        code = 1
    try:
        with report_path.open("x", encoding="utf-8") as stream:
            json.dump(report, stream, ensure_ascii=False, indent=2, allow_nan=False)
            stream.write("\n")
    except (OSError, ValueError):
        print('{"error":"REPORT_WRITE_FAILED"}', file=sys.stderr)
        return 1
    print(json.dumps({"decision": report["decision"], "adoption_allowed": False}))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
