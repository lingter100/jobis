"""자소서 초안·첨삭을 실제 GMS 모델에 호출해 서비스 계약대로 동작하는지 점검한다.

자동 테스트는 고정 합성 응답만 쓰므로(EXP-0187) 실제 모델의 구조화 출력·분량·지연·토큰은 여기서 본다.
입력은 비개인 합성 자료만 쓰고 키·토큰은 출력하지 않는다. 답변 원문은 화면에만 보여 주며
--json 요약에는 넣지 않는다(실험 기록에는 수치만 옮긴다).

  cd services/ai
  uv run python scripts/cover_letter_live_check.py                                 # 서비스 코드로 GMS 직접 호출
  uv run python scripts/cover_letter_live_check.py --server http://127.0.0.1:8000  # 실행 중인 AI 서버 내부 경로 경유
  uv run python scripts/cover_letter_live_check.py --case all --max-length 1000 --json live-check.json

GMS_API_KEY와 COVER_LETTER_AI_INTERNAL_TOKEN은 환경 변수에서, 없으면 저장소 루트 .env에서 읽는다.
GMS 호출마다 크레딧이 차감된다(안내값 20, ADR-0176). 보정이 일어나면 한 사례가 2~4건을 쓴다.

배포 전 코드를 서버 키로 시험할 때(EXP-0177 방식)는 현재 작업 폴더의 cover_letter.py를 이 파일 앞에 붙인
한 파일을 만들어, 실행 중인 개발 AI 컨테이너의 표준입력으로 넘긴다. 컨테이너의 옛 모듈과 파일은 바꾸지 않는다.

  uv run python scripts/cover_letter_live_check.py --write-bundle live-check-bundle.py
  scp live-check-bundle.py <개발 서버>:/tmp/
  ssh <개발 서버> "sudo docker exec -i -e GMS_COVER_LETTER_MODEL=gpt-6.1-sol jobis-dev-ai-1 \
    python - < /tmp/live-check-bundle.py"

배포 뒤에는 이미지에 이 파일이 들어 있으므로 컨테이너에서 바로 실행한다.

  sudo docker exec jobis-dev-ai-1 python scripts/cover_letter_live_check.py
"""

import argparse
import asyncio
import json
import sys
import time
import uuid
from pathlib import Path

import httpx

# --write-bundle로 만든 파일에서는 새 cover_letter.py가 이 코드 앞에 붙어 있다. 그때는 앞에서 정의된 새 코드를
# 그대로 쓰고, 실행 위치(컨테이너)에 배포돼 있는 옛 모듈은 불러오지 않는다.
BUNDLED = "GmsCoverLetterClient" in globals()
# 묶음은 컨테이너의 작업 폴더(/app)에서 실행되므로 그 위치의 collector를 쓴다.
ROOT = Path.cwd() if BUNDLED or "__file__" not in globals() else Path(__file__).resolve().parents[1]  # services/ai
sys.path.insert(0, str(ROOT))

if not BUNDLED:
    from app.ai.cover_letter import (
        CoverLetterGenerationError,
        CoverLetterGenerationRequest,
        GmsCoverLetterClient,
        _allowed_requirement_ids,
        _minimum_length,
        _utf16_length,
    )
from collector.config import load_env

CREDITS_PER_CALL = 20  # 2026-11-16 GMS 화면 안내값(ADR-0176). 실제 차감은 GMS 화면에서 확인한다.
SERVICE_TIMEOUT_SECONDS = 75.0  # AI 서비스가 최초 생성·보정·복구에 함께 쓰는 제한
CENTRAL_API_TIMEOUT_SECONDS = 80.0  # 중앙 API가 AI 서비스를 기다리는 제한

EXPERIENCES = [
    {
        "id": "experience-1",
        "title": "주문 조회 API 응답 속도 개선",
        "content": "교육 과정 팀 프로젝트에서 주문 내역 조회가 느리다는 사용자 의견을 받아 원인을 찾고 개선했다.",
        "role": "백엔드 담당으로 조회 API와 DB 쿼리를 맡았다.",
        "action": "느린 쿼리를 실행 계획으로 확인하고 복합 인덱스를 추가했으며 반복 조회를 캐시로 줄였다.",
        "result": "평균 응답 시간이 1.8초에서 0.4초로 줄었고 팀 회고에서 조회 지연 의견이 사라졌다.",
        "skills": ["Java", "Spring Boot", "MySQL"],
    },
    {
        "id": "experience-2",
        "title": "배포 절차 자동화",
        "content": "수동 배포에서 설정 누락이 반복되어 배포 절차를 자동화했다.",
        "role": "배포 스크립트 작성과 검증 단계 설계를 맡았다.",
        "action": "빌드·테스트·배포를 파이프라인으로 묶고 배포 전 상태 확인 단계를 넣었다.",
        "result": "배포 시간이 30분에서 8분으로 줄었고 한 달 동안 설정 누락이 발생하지 않았다.",
        "skills": ["Jenkins", "Docker"],
    },
]

JOB_POSTING = {
    "postingId": "synthetic-posting-1",
    "positionId": "synthetic-posting-1-1",
    "companyName": "합성커머스",
    "postingTitle": "2026년 하반기 신입 개발자 채용",
    "positionTitle": "백엔드 개발",
    "description": "주문·결제 서비스를 안정적으로 운영하고 대량 요청에도 빠르게 응답하는 API를 개발합니다.",
    "responsibilities": [
        "주문·결제 API 설계와 개발",
        "느린 조회 원인 분석과 성능 개선",
        "배포 자동화와 서비스 운영 안정화",
    ],
    "qualifications": [
        "Java와 Spring 기반 서버 개발 경험",
        "관계형 데이터베이스 설계와 쿼리 작성 능력",
    ],
    "preferredQualifications": ["성능 측정과 개선 경험", "CI/CD 구축 경험"],
    "keywords": ["백엔드", "Java", "Spring", "MySQL"],
}

REVISE_ANSWER = (
    "저는 백엔드 개발자로서 사용자가 불편을 느끼는 지점을 찾아 개선하는 일을 좋아합니다. "
    "팀 프로젝트에서 주문 조회가 느리다는 의견을 듣고 쿼리를 고쳐 응답 시간을 줄인 경험이 있습니다. "
    "또한 배포를 자동화해 팀의 시간을 아꼈습니다. 귀사에서도 열심히 배우며 성장하겠습니다."
)

CASES = {
    "draft-posting": {
        "label": "초안 · 공고 연결",
        "question": "지원 동기와 입사 후 이루고 싶은 목표를 작성해 주세요.",
        "mode": "draft",
        "jobPosting": JOB_POSTING,
    },
    "revise-posting": {
        "label": "첨삭 · 공고 연결",
        "question": "지원 동기와 입사 후 이루고 싶은 목표를 작성해 주세요.",
        "mode": "revise",
        "currentAnswer": REVISE_ANSWER,
        "jobPosting": JOB_POSTING,
    },
    "draft-no-posting": {
        "label": "초안 · 공고 없음",
        "question": "문제를 발견하고 해결한 경험을 작성해 주세요.",
        "mode": "draft",
        "jobContext": "합성커머스 백엔드 개발",
    },
}
DEFAULT_CASES = ["draft-posting", "revise-posting"]


def build_payload(name: str, max_length: int) -> dict:
    case = {key: value for key, value in CASES[name].items() if key != "label"}
    return {"currentAnswer": "", "maxLength": max_length, "experiences": EXPERIENCES, **case}


def _provider_summary(body: bytes) -> dict:
    """공급자 응답에서 상태·토큰만 뽑는다. 실패 응답은 원인 진단용 오류 문구 앞부분만 남긴다."""
    try:
        payload = json.loads(body)
    except ValueError:
        return {"status": "non-json"}
    if not isinstance(payload, dict):
        return {"status": "non-object"}
    summary: dict = {"status": payload.get("status")}
    details = payload.get("incomplete_details")
    if isinstance(details, dict) and details.get("reason"):
        summary["incomplete_reason"] = details["reason"]
    usage = payload.get("usage")
    if isinstance(usage, dict):
        summary["input_tokens"] = usage.get("input_tokens")
        summary["output_tokens"] = usage.get("output_tokens")
        output_details = usage.get("output_tokens_details")
        if isinstance(output_details, dict):
            summary["reasoning_tokens"] = output_details.get("reasoning_tokens")
    error = payload.get("error")
    if error:
        text = error.get("message") if isinstance(error, dict) else error
        summary["provider_error"] = str(text)[:300]
    return summary


def _request_summary(body: bytes) -> dict:
    """서비스가 보정 호출에 실어 보낸 사유와 직전 답변 길이만 뽑는다. 입력 원문은 남기지 않는다."""
    try:
        correction = json.loads(json.loads(body)["input"]).get("correction")
    except (ValueError, KeyError, TypeError, AttributeError):
        return {}
    if not isinstance(correction, dict):
        return {}
    return {
        "correction_reasons": correction.get("reasons"),
        "previous_characters": correction.get("currentCharacterCount"),
    }


class RecordingTransport(httpx.AsyncBaseTransport):
    """서비스 코드가 보내는 GMS 호출을 그대로 통과시키며 호출별 시간·상태·토큰을 적는다."""

    def __init__(self, inner: httpx.AsyncBaseTransport | None = None):
        self.inner = inner or httpx.AsyncHTTPTransport()
        self.calls: list[dict] = []

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        started = time.monotonic()
        try:
            response = await self.inner.handle_async_request(request)
            body = await response.aread()
            await response.aclose()
        except httpx.HTTPError as error:
            self.calls.append({"seconds": round(time.monotonic() - started, 1), "error": type(error).__name__})
            raise
        record = {"seconds": round(time.monotonic() - started, 1), "http_status": response.status_code}
        record.update(_request_summary(request.content))
        record.update(_provider_summary(body))
        self.calls.append(record)
        # 본문을 이미 풀어 읽었으므로 압축·길이 헤더는 빼고 돌려준다.
        headers = [
            (key, value)
            for key, value in response.headers.items()
            if key.lower() not in {"content-encoding", "content-length", "transfer-encoding"}
        ]
        return httpx.Response(response.status_code, headers=headers, content=body)

    async def aclose(self) -> None:
        await self.inner.aclose()


async def run_direct(env: dict, payload: dict, inner: httpx.AsyncBaseTransport | None = None) -> dict:
    transport = RecordingTransport(inner)
    outcome: dict = {"calls": transport.calls}
    started = time.monotonic()
    try:
        client = GmsCoverLetterClient(
            env.get("GMS_API_KEY", ""),
            env.get("GMS_COVER_LETTER_MODEL", "gpt-6.1-sol"),
            base_url=env.get("GMS_BASE_URL", GmsCoverLetterClient.DEFAULT_BASE_URL),
            transport=transport,
        )
        result = await client.generate(CoverLetterGenerationRequest.model_validate(payload))
        outcome["result"] = result.model_dump(by_alias=True)
    except CoverLetterGenerationError as error:
        outcome["error"] = {"status": error.status, "code": error.code}
    outcome["seconds"] = round(time.monotonic() - started, 1)
    return outcome


async def run_server(env: dict, server: str, payload: dict, inner: httpx.AsyncBaseTransport | None = None) -> dict:
    request_id = str(uuid.uuid4())
    outcome: dict = {"calls": [], "request_id": request_id}
    started = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=CENTRAL_API_TIMEOUT_SECONDS, transport=inner) as client:
            response = await client.post(
                server.rstrip("/") + "/internal/cover-letter/generate",
                headers={
                    "Authorization": "Bearer " + env.get("COVER_LETTER_AI_INTERNAL_TOKEN", ""),
                    "X-Request-ID": request_id,
                },
                json=payload,
            )
        try:
            body = response.json()
        except ValueError:
            body = {}
        if response.status_code == 200 and isinstance(body, dict):
            outcome["result"] = body
        else:
            detail = body.get("detail") if isinstance(body, dict) else None
            outcome["error"] = {"status": response.status_code, "code": str(detail or "UNKNOWN")}
    except httpx.TimeoutException:
        outcome["error"] = {"status": 0, "code": "CENTRAL_API_TIMEOUT"}
    except httpx.HTTPError as error:
        outcome["error"] = {"status": 0, "code": "AI_SERVER_UNREACHABLE:" + type(error).__name__}
    outcome["seconds"] = round(time.monotonic() - started, 1)
    return outcome


def contract_checks(payload: dict, result: dict, expected_model: str, seconds: float, limit: float) -> list[tuple]:
    """중앙 API가 AI 응답을 다시 검사하는 항목과 같은 기준. (이름, 통과 여부, 실패가 오류인지)"""
    request = CoverLetterGenerationRequest.model_validate(payload)
    answer = str(result.get("answer", ""))
    count = _utf16_length(answer)
    minimum = _minimum_length(request.max_length)
    experience_ids = {experience.id for experience in request.experiences}
    allowed_requirements = _allowed_requirement_ids(request.job_posting)
    used = set(result.get("usedExperienceIds", []))
    matched = set(result.get("matchedJobRequirementIds", []))
    checks = [
        (f"모델 {expected_model}", result.get("model") == expected_model, True),
        ("글자 수 표기 일치", result.get("characterCount") == count, True),
        ("최대 길이 이내", count <= (request.max_length or 1_000), True),
        ("최소 분량 충족", count >= minimum, False),
        ("경험 근거가 입력 경험 안에 있음", used <= experience_ids, True),
        ("공고 근거가 제공 범위 안에 있음", matched <= allowed_requirements, True),
        (f"제한 시간 {limit:.0f}초 이내", seconds < limit, True),
    ]
    if allowed_requirements:
        checks.append(("공고 근거 1건 이상 연결", bool(matched), True))
    return checks


def describe_call(index: int, call: dict) -> str:
    if "error" in call:
        return f"    호출 {index}: 네트워크 오류 {call['error']} ({call['seconds']}초)"
    parts = [f"HTTP {call.get('http_status')}", str(call.get("status")), f"{call['seconds']}초"]
    if call.get("incomplete_reason"):
        parts.append(f"중단 {call['incomplete_reason']}")
    if call.get("output_tokens") is not None:
        parts.append(
            f"입력 {call.get('input_tokens')} · 출력 {call.get('output_tokens')}"
            f"(추론 {call.get('reasoning_tokens')}) 토큰"
        )
    line = f"    호출 {index}: " + " · ".join(parts)
    if call.get("correction_reasons"):
        reasons = ", ".join(str(reason) for reason in call["correction_reasons"])
        line += f"\n      보정 호출: 사유 {reasons} · 직전 답변 {call.get('previous_characters')}자"
    if call.get("provider_error"):
        line += f"\n      공급자 오류: {call['provider_error']}"
    return line


def report_case(name: str, payload: dict, outcome: dict, args, expected_model: str) -> dict:
    limit = CENTRAL_API_TIMEOUT_SECONDS if args.server else SERVICE_TIMEOUT_SECONDS
    calls = outcome["calls"]
    summary = {
        "case": name,
        "mode": payload["mode"],
        "maxLength": payload["maxLength"],
        "seconds": outcome["seconds"],
        "gmsCalls": len(calls) if not args.server else None,
        # 보정이 있었다면 첫 보정 호출이 들고 있는 직전 길이가 최초 답변의 길이다.
        "firstPassCharacters": next(
            (call["previous_characters"] for call in calls if call.get("previous_characters") is not None), None
        ),
        "calls": calls,
    }
    limit_label = f"최대 {payload['maxLength']}자" if payload["maxLength"] else "글자 수 제한 미표기"
    print(f"\n[{name}] {CASES[name]['label']} · {limit_label}")
    if outcome.get("request_id"):
        print(f"  요청 ID: {outcome['request_id']} (AI 서버 로그와 대조)")
    for index, call in enumerate(calls, 1):
        print(describe_call(index, call))
    if calls:
        print(f"  GMS 호출 {len(calls)}건 · 안내 기준 약 {len(calls) * CREDITS_PER_CALL} 크레딧(추정)")

    if "error" in outcome:
        error = outcome["error"]
        summary.update(ok=False, errorCode=error["code"], errorStatus=error["status"])
        print(f"  결과: 실패 {error['code']} (HTTP {error['status']}) · {outcome['seconds']}초")
        return summary

    result = outcome["result"]
    checks = contract_checks(payload, result, expected_model, outcome["seconds"], limit)
    failed = [label for label, passed, is_error in checks if not passed and is_error]
    warned = [label for label, passed, is_error in checks if not passed and not is_error]
    summary.update(
        ok=not failed,
        corrected=result.get("corrected"),
        characterCount=result.get("characterCount"),
        minimumLength=result.get("minimumLength"),
        targetLength=result.get("targetLength"),
        lengthRequirementMet="최소 분량 충족" not in warned,
        matchedJobRequirementIds=result.get("matchedJobRequirementIds"),
        usedExperienceIds=result.get("usedExperienceIds"),
        missingInformationCount=len(result.get("missingInformation", [])),
        failedChecks=failed,
    )
    print(
        f"  결과: {'성공' if not failed else '계약 불일치'} · {outcome['seconds']}초 · 보정 {result.get('corrected')}"
    )
    print(
        f"  분량: {result.get('characterCount')}자 "
        f"(허용 {result.get('minimumLength')}~{payload['maxLength'] or 1000}, 목표 {result.get('targetLength')})"
    )
    print(f"  공고 근거: {', '.join(result.get('matchedJobRequirementIds', [])) or '없음'}")
    print(f"  사용 경험: {', '.join(result.get('usedExperienceIds', [])) or '없음'}")
    print(f"  부족 정보: {len(result.get('missingInformation', []))}건")
    for label in failed:
        print(f"  [실패] {label}")
    for label in warned:
        print(f"  [주의] {label} (서비스는 lengthRequirementMet=false로 돌려준다)")
    if not args.hide_answers:
        print("  --- 답변 ---")
        print("  " + str(result.get("answer", "")).replace("\n", "\n  "))
        for reason in result.get("reasons", []):
            print(f"  이유: {reason}")
        for item in result.get("missingInformation", []):
            print(f"  부족: {item}")
    return summary


def preflight(env: dict, args) -> str | None:
    if args.server:
        if len(env.get("COVER_LETTER_AI_INTERNAL_TOKEN", "")) < 32:
            return "COVER_LETTER_AI_INTERNAL_TOKEN이 없거나 32자 미만입니다. 저장소 루트 .env에 넣어 주세요."
        return None
    if not env.get("GMS_API_KEY", "").strip():
        hint = " 예전 이름 OPENAI_API_KEY는 더 이상 읽지 않습니다." if "OPENAI_API_KEY" in env else ""
        return (
            "GMS_API_KEY가 없습니다. 로컬은 저장소 루트 .env, 서버는 AI 환경 파일(<환경>-ai.env)에 "
            "SSAFY GMS 팀 키가 있어야 합니다." + hint
        )
    return None


async def main_async(args, env: dict, inner: httpx.AsyncBaseTransport | None = None) -> int:
    names = list(CASES) if "all" in args.case else list(dict.fromkeys(args.case))
    expected_model = env.get("GMS_COVER_LETTER_MODEL", "gpt-6.1-sol").strip() or "gpt-6.1-sol"
    target = f"AI 서버 {args.server}" if args.server else "GMS 직접 호출(서비스 코드 경로)"
    print(f"자소서 AI 실호출 점검 · 대상: {target} · 기대 모델: {expected_model} · 사례 {len(names)}건")

    summaries = []
    for name in names:
        payload = build_payload(name, args.max_length)
        if args.server:
            outcome = await run_server(env, args.server, payload, inner)
        else:
            outcome = await run_direct(env, payload, inner)
        summaries.append(report_case(name, payload, outcome, args, expected_model))

    print("\n요약")
    print("사례 | 결과 | 소요(초) | GMS 호출 | 글자 수 | 분량 충족 | 보정")
    for item in summaries:
        row = [
            item["case"],
            "성공" if item["ok"] else item.get("errorCode", "계약 불일치"),
            item["seconds"],
            "-" if item["gmsCalls"] is None else item["gmsCalls"],
            item.get("characterCount", "-"),
            item.get("lengthRequirementMet", "-"),
            item.get("corrected", "-"),
        ]
        print(" | ".join(str(value) for value in row))
    if args.server:
        print("서버 경유에서는 호출 수·토큰이 보이지 않습니다. AI 서버 로그나 직접 호출 결과를 함께 확인하세요.")
    if any(item.get("errorCode") == "COVER_LETTER_AI_NOT_CONFIGURED" for item in summaries):
        print(
            "NOT_CONFIGURED: 키가 없거나 GMS가 401/403을 돌려준 경우입니다. 서버 경유라면 AI 서버를 "
            "`uv run --env-file ../../.env uvicorn app.main:app --port 8000`처럼 .env를 읽혀 다시 시작하세요."
        )
    if args.json:
        Path(args.json).write_text(
            json.dumps(
                {"target": "server" if args.server else "direct", "model": expected_model, "cases": summaries},
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
        print(f"수치 요약 저장: {args.json} (답변 원문 제외)")
    return 0 if all(item["ok"] for item in summaries) else 1


def parse_args(argv: list[str] | None = None):
    parser = argparse.ArgumentParser(description="자소서 초안·첨삭 실제 GMS 호출 점검 (비개인 합성 입력)")
    parser.add_argument("--server", help="실행 중인 AI 서버 주소. 주면 내부 경로와 서버 토큰을 거쳐 호출한다")
    parser.add_argument(
        "--case",
        action="append",
        choices=[*CASES, "all"],
        help=f"실행할 사례. 여러 번 줄 수 있다 (기본: {', '.join(DEFAULT_CASES)})",
    )
    parser.add_argument("--max-length", type=int, default=700, help="문항 글자 수 제한. 0은 제한 미표기 (기본 700)")
    parser.add_argument("--hide-answers", action="store_true", help="답변 원문을 화면에 출력하지 않는다")
    parser.add_argument("--json", help="수치 요약을 저장할 JSON 경로 (답변 원문 제외)")
    parser.add_argument(
        "--write-bundle",
        metavar="PATH",
        help="호출하지 않고 현재 cover_letter.py와 이 스크립트를 한 파일로 묶어 저장한다 (컨테이너 표준입력 실행용)",
    )
    args = parser.parse_args(argv)
    args.case = args.case or DEFAULT_CASES
    if not 0 <= args.max_length <= 10_000:
        parser.error("--max-length는 0 이상 10000 이하여야 합니다.")
    return args


def write_bundle(path: str) -> int:
    if BUNDLED or "__file__" not in globals():
        print("묶음 파일 안에서는 다시 묶을 수 없습니다. 저장소의 스크립트로 실행해 주세요.", file=sys.stderr)
        return 2
    service_code = (ROOT / "app" / "ai" / "cover_letter.py").read_bytes()
    Path(path).write_bytes(service_code.rstrip() + b"\n\n\n" + Path(__file__).read_bytes())
    print(f"묶음 저장: {path} (키·토큰 없음. 실행할 컨테이너의 환경 변수를 쓴다)")
    return 0


def main() -> int:
    # 출력 경로의 인코딩이 CP949여도 모델 답변의 일부 문자 때문에 중단되지 않게 한다.
    sys.stdout.reconfigure(errors="replace")
    args = parse_args()
    if args.write_bundle:
        return write_bundle(args.write_bundle)
    env = load_env()
    problem = preflight(env, args)
    if problem:
        print(problem, file=sys.stderr)
        return 2
    return asyncio.run(main_async(args, env))


if __name__ == "__main__":
    raise SystemExit(main())
