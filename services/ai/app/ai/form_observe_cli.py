"""실제 공개 지원 양식 관찰과 명시적으로 설정한 중앙 API 전달."""

import argparse
import json
from pathlib import Path

from pydantic import ValidationError

from .form_observation import FormObservation
from .form_store import StoreError, store_observation
from .greenhouse_form import ObservationError
from .public_form import observe


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--url", help="지원되는 공개 실제 지원 페이지 URL")
    source.add_argument("--observation", type=Path, help="이미 확인한 관찰 파일. 같은 전송 키로 재시도")
    parser.add_argument("--output", type=Path, help="새 관찰 파일(기존 파일 덮어쓰기 금지)")
    parser.add_argument("--central-config", type=Path, help="합의된 중앙 endpoint/token JSON. 미지정이면 관찰만 수행")
    args = parser.parse_args(argv)
    if bool(args.url) != bool(args.output):
        parser.error("새 관찰은 --url과 --output, 재전송은 --observation을 사용한다")
    try:
        if args.url:
            with args.output.open("x", encoding="utf-8") as output:
                try:
                    observation = observe(args.url)
                except ObservationError as exc:
                    output.write(json.dumps({"status": "incomplete", "code": str(exc)}) + "\n")
                    raise
                output.write(observation.model_dump_json(indent=2) + "\n")
        else:
            if args.observation.stat().st_size > 2_000_000:
                raise ValueError()
            observation = FormObservation.model_validate_json(args.observation.read_bytes())
        storage = {"status": "not_configured", "readbackVerified": False}
        if args.central_config:
            config = json.loads(args.central_config.read_text(encoding="utf-8"))
            if set(config) != {"endpoint", "token"}:
                raise ValueError()
            storage = store_observation(observation, endpoint=config["endpoint"], token=config["token"])
        print(
            json.dumps(
                {
                    "status": observation.status,
                    "questionGroups": len(observation.questions),
                    "matchedLongTextQuestions": sum(
                        q.kind == "long_text" and all(c.page_match == "matched" for c in q.controls)
                        for q in observation.questions
                    ),
                    "formRevision": observation.form_revision,
                    "storage": storage,
                    "coverage": observation.coverage,
                    "draftingAuthorized": False,
                },
                ensure_ascii=False,
            )
        )
        return 0 if storage["status"] == "stored" else 2
    except StoreError as exc:
        unknown = str(exc) in {"STORE_OUTCOME_UNKNOWN", "STORE_READBACK_UNCONFIRMED"}
        print(json.dumps({"status": "incomplete", "code": str(exc), "stored": None if unknown else False}))
        return 2
    except ObservationError as exc:
        print(json.dumps({"status": "incomplete", "code": str(exc), "stored": False}))
        return 2
    except (OSError, ValueError, TypeError, AttributeError, ValidationError):
        print(json.dumps({"status": "failed", "code": "INVALID_INPUT_OR_CONTRACT", "stored": False}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
