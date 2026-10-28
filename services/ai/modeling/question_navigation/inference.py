"""고정 관찰 자료의 순차 추론. GPU 서버 내부의 로컬 모델 API만 호출한다."""

import argparse
import json
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from .contract import digest, validate_action, validate_extraction
from .prompts import EXTRACTION, EXTRACTION_V2, NAVIGATION, NAVIGATION_V2, output_schema


def local_endpoint(value):
    parsed = urlsplit(value)
    if (
        parsed.scheme != "http"
        or parsed.hostname not in {"127.0.0.1", "localhost", "::1"}
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("LOCAL_MODEL_ENDPOINT_REQUIRED")
    return value.rstrip("/")


def messages_for(case, task, profile="v1"):
    if task not in {"navigate", "extract"} or profile not in {"v1", "v2"}:
        raise ValueError("EVALUATION_CONDITION_INVALID")
    observation = case["observation"]
    if digest(observation) != case["source_sha256"]:
        raise ValueError("SOURCE_HASH_MISMATCH")
    prompt = EXTRACTION if task == "extract" else NAVIGATION
    if profile == "v2":
        prompt = EXTRACTION_V2 if task == "extract" else NAVIGATION_V2
    return [
        {"role": "system", "content": prompt},
        {
            "role": "user",
            "content": json.dumps({"target": case.get("target"), "observation": observation}, ensure_ascii=False),
        },
    ]


def evaluate_case(case, task, model, request, profile="v1"):
    messages = messages_for(case, task, profile)
    body = {
        "model": model,
        "messages": messages,
        "temperature": 0,
        "seed": 214,
        "max_tokens": 2048,
        "chat_template_kwargs": {"enable_thinking": False},
    }
    if profile == "v2":
        body["response_format"] = {
            "type": "json_schema",
            "json_schema": {"name": "application_question_" + task, "strict": True, "schema": output_schema(task)},
        }
    row = {
        "id": case["id"],
        "profile": profile,
        "task": task,
        "source_sha256": case["source_sha256"],
        "request_sha256": digest(body),
        "prompt_sha256": digest(messages[0]),
        "status": "failed",
        "questions": [],
        "raw": None,
        "finish_reason": None,
        "usage": None,
        "error": None,
    }
    started = time.perf_counter()
    try:
        response = request(body)
        choice = response["choices"][0]
        row.update(raw=choice["message"]["content"], finish_reason=choice["finish_reason"], usage=response.get("usage"))
        if row["finish_reason"] != "stop":
            raise ValueError("INCOMPLETE_GENERATION")
        result = json.loads(row["raw"])
        if not isinstance(result, dict):
            raise TypeError("OBJECT_REQUIRED")
        if task == "extract":
            validate_extraction(result, case["observation"])
            row.update(result)
        else:
            validate_action(result, case["observation"])
            row.update(status="proposed", proposal=result)
    except HTTPError as exc:
        # 로컬 모델 서버 실패도 응답 본문과 함께 보존한다. 과거 실패를 재구성하지 않는다.
        row["error"] = {"type": type(exc).__name__, "message": str(exc)[:300], "http_status": exc.code}
        row["http_error_body"] = exc.read(16_384).decode("utf-8", errors="replace")
    except (ValueError, KeyError, IndexError, TypeError, OSError) as exc:
        row["error"] = {"type": type(exc).__name__, "message": str(exc)[:300]}
    row["latency_seconds"] = time.perf_counter() - started
    return row


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--endpoint", default="http://127.0.0.1:8214/v1")
    parser.add_argument("--model", default="question-eval-214")
    parser.add_argument("--model-ref", required=True, help="현재 로드한 모델 경로/고정 revision")
    parser.add_argument("--task", choices=["extract", "navigate"], default="extract")
    parser.add_argument("--profile", choices=["v1", "v2"], default="v1")
    args = parser.parse_args()
    endpoint = local_endpoint(args.endpoint)
    cases = [json.loads(line) for line in args.input.read_text(encoding="utf-8").split("\n") if line.strip()]
    if len({case["id"] for case in cases}) != len(cases):
        raise ValueError("DUPLICATE_CASE_ID")
    for case in cases:
        messages_for(case, args.task, args.profile)

    def request(body):
        req = Request(
            endpoint + "/chat/completions",
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urlopen(req, timeout=120) as response:
            return json.load(response)

    # 실패 행과 raw도 보존하며 기존 실행 파일을 덮어쓰지 않는다.
    with args.out.open("x", encoding="utf-8") as stream:
        for case in cases:
            row = evaluate_case(case, args.task, args.model, request, args.profile)
            row["model_ref"] = args.model_ref
            stream.write(json.dumps(row, ensure_ascii=False) + "\n")
            stream.flush()


if __name__ == "__main__":
    main()
