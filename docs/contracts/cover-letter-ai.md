# 자소서 AI 초안·첨삭 계약

- 상태: 구현
- 결정: [ADR-0176](../adr/0176-cover-letter-gpt-6-1-sol-responses.md)
- 검증: [EXP-0157](../records/experiments/0157-cover-letter-ai-generation.md), [EXP-0158](../records/experiments/0158-cover-letter-ai-gms-migration.md), [EXP-0173](../records/experiments/0173-cover-letter-posting-context.md), [EXP-0187](../records/experiments/0187-cover-letter-gpt-6-1-sol.md)

## 흐름과 권한

1. 사용자는 실제 지원 페이지에서 문항·글자 수를 확인하고 편집기에서 확인 완료를 선택한다.
2. 공고에서 작성할 때 웹은 문항, `postingId`, `positionId`, 현재 답변, 글자 수, `draft|revise`만
   중앙 API에 보낸다. 공고 원문은 브라우저가 보내지 않는다.
3. 중앙 API가 공고 저장소에서 공고·직무 소속 관계와 실제 수집 원문을 확인하고, 로그인 회원의 최근 저장
   경험을 직접 조회한다. 브라우저가 회원 ID, 경험 목록, 회사 정보나 공고 원문을 지정하지 않는다.
4. 중앙 API는 전용 서버 토큰으로 AI 서비스의 내부 경로를 호출한다.
5. AI 서비스만 GMS 팀 키를 읽어 Responses API를 `store=false`로 호출하고, 구조화 결과의 길이,
   경험 ID와 공고 근거 ID를 검사한다. 최초 답변의 분량 또는 공고·경험 연결이 부족하면 같은 사실 입력과
   기존 초안을 사용해 자동 보정한다. 최대 길이 초과 결과는 부족 정보가 있어도 전체 축약 재작성하고,
   축약 결과가 너무 짧을 때만 남은 핵심 내용을 한 번 더 보강한다.
6. 웹은 결과·이유·근거·부족 정보를 미리 보여 준다. 사용자가 적용하기 전에는 현재 답변을 바꾸지
   않으며, 요청 이후 문항·답변·한도가 달라졌으면 늦게 도착한 결과를 적용하지 않는다.

계정 이메일·닉네임·첨부 원본·채용 사이트 세션은 GMS에 보내지 않는다. AI 서비스는 입력·출력
본문을 로그나 별도 저장소에 남기지 않는다. 모델 결과에는 저장·입력·제출 권한이 없다.

## 사용자 API

`POST /api/v1/cover-letter-ai/suggestions`

- 인증: Jobis 회원 세션과 CSRF
- 응답: `Cache-Control: no-store`

```json
{
  "question": "지원 동기와 입사 후 목표를 작성해 주세요.",
  "postingId": "수집 공고 ID",
  "positionId": "공고 안의 직무 ID",
  "maxLength": 700,
  "mode": "draft",
  "currentAnswer": "",
  "questionConfirmed": true
}
```

```json
{
  "model": "gpt-6.1-sol",
  "answer": "사용자에게 미리 보여 줄 제안",
  "characterCount": 680,
  "minimumLength": 630,
  "lengthRequirementMet": true,
  "targetLength": 665,
  "maxLength": 700,
  "reasons": ["문항과 경험을 연결한 이유"],
  "evidence": [
    {
      "experienceId": "저장 경험 ID",
      "title": "서버가 다시 붙인 경험 제목",
      "usedFacts": ["답변에 사용한 사실"]
    }
  ],
  "usedExperienceIds": ["저장 경험 ID"],
  "matchedJobRequirementIds": ["posting-description"],
  "missingInformation": ["추가 확인이 필요한 정보"],
  "safetyTrimmed": false,
  "corrected": false
}
```

공고와 직무 식별자는 둘 다 있거나 둘 다 없어야 한다. 중앙 API는 서버 설정
`POSTING_CATALOG_URL`에서 해당 공고를 다시 읽고 `positionId`가 그 공고에 속하는지 확인한다. 회사명,
공고명, 직무명, 수집 원문, 태그와 고용 형태만 최대 크기로 제한해 내부 요청에 넣는다. 검수 전 GPU 공고
분석 결과는 회사·직무 사실의 근거로 사용하지 않는다. 원문이 아직 준비되지 않았으면 없는 업무·자격을
추측하지 않는다. 공고 없이 시작한 기존 작성 흐름은 `jobContext` 식별 문구를 호환 입력으로 허용하지만
회사 사실의 근거로 사용하지 않는다.

`maxLength`가 1 이상이면 서버는 올림 기준 90%를 `minimumLength`, 95%를 `targetLength`로 계산한다.
예를 들어 1,000자 문항의 권장 범위는 900~1,000자이고 생성 목표는 950자다. 목표는 허용 범위의 가운데에
두어 모델이 조금 길게 써도 상한을 넘지 않게 한다(EXP-0188). AI 서비스와 중앙 API는 같은 계산식을 쓰며,
한쪽만 바꾸면 중앙 API가 모든 응답을 거부한다. 글자 수는 브라우저
`textarea maxlength`와 같은 UTF-16 코드 단위다. 지정 한도를 넘은 모델 결과를 코드에서 잘라 성공으로
반환하지 않는다. `safetyTrimmed`는 이전 응답 계약 호환을 위해 유지하지만 현행 구현은 항상 `false`다.
최초 분량 미달을 한 번 보정한 뒤에도 최소 길이보다 짧으면 결과를 버리지 않고
`lengthRequirementMet=false`로 반환한다. 중앙 API는
실제 글자 수와 최소·목표·최대 길이, 회원이 실제 보유한 경험 ID, 서버가 제공한 공고 근거 ID를 다시
검사한다. `usedExperienceIds`는 검증을 통과한 `evidence`에서 다시 계산한다.

최초 답변이 최소 길이 미달, 실제 공고 근거 미반영, 저장 경험과 공고의 연결 누락 중 하나이고
`missingInformation`이 비어 있으면 최초 답변을 `currentAnswer`에 넣어 한 번 다시 호출한다. 최대 길이
초과는 `missingInformation` 유무와 관계없이 답변 전체를 한 번 축약 재작성한다. 공개 작업 유형은 계속
`draft|revise`이며 내부 `correction.reasons`로 부족 조건만 전달한다.

초안은 먼저 문항에 답하고, 공고의 업무·자격을 모두 나열하지 않는다. 저장 경험으로 가장 잘 뒷받침할 수 있는
항목 한두 개(업무·자격 우선, 우대 사항은 그다음)와 그에 가장 잘 맞는 경험 하나를 중심으로 역할·행동·결과,
직무 강점, 기여 방향을 연결한다. 다른 경험은 문항이 요구하거나 분량이 남을 때만 짧게 덧붙이고, 분량이 짧은
문항은 항목 하나와 경험 하나에 집중한다. 첨삭은 기존 사실과 의도를 보존하면서 공고와 무관한 일반 문장을
줄이고, 기존 답변과 가장 잘 맞는 항목 한두 개에만 연결한다. `matchedJobRequirementIds`에는 답변에서 실제로
다룬 항목만 적는다(EXP-0188).

축약은 문항의 직접 답변, 경험의 역할·행동·결과, 나열한 각 항목, 직무 연결과 결론을 보존하고 중복,
근거 없는 일반론, 불필요한 수식어·전환 문구, 문항과 먼 배경, 우선순위가 낮은 예시 순서로 덜어낸다.
첫 축약 결과가 여전히 최대 길이를 넘으면 보존한 핵심과 전체 구조를 유지한 채 한 번 더 간결하게 쓰고,
최소 길이보다 짧아지면 삭제한 비핵심 내용을 되살리지 않고 남은 핵심 사실과 논리만 한 번 보강한다.
보강 결과가 오히려 짧아지거나 최대 길이를 넘으면 허용 범위 안에서 목표 길이에 더 가까웠던 첫 축약
결과를 유지한다. 두 번 축약해도 최대 길이를 넘으면 `COVER_LETTER_AI_LENGTH_TARGET_NOT_MET`으로 결과를
적용하지 않는다. 균형 보정 뒤에도 최소 길이에 못 미친 경우, 최초 분량 미달 보정이 실패한 경우와 부족
정보가 있는 짧은 답변은 `lengthRequirementMet=false`로 반환할 수 있다. 공고·경험 연결 계약을 충족하지
못한 결과도 반환하지 않는다.

`maxLength=0`은 지원 페이지에 제한이 표시되지 않았다는 뜻이다. 이 경우 `minimumLength`와
`targetLength`는 0이며, AI 서비스는 1,000자를 내부 안전 상한으로만 적용한다.

## 내부 API

`POST /internal/cover-letter/generate`

- 인증: `Authorization: Bearer <COVER_LETTER_AI_INTERNAL_TOKEN>`, 32자 이상
- 브라우저 `Origin` 헤더가 있으면 거부
- 요청·응답 최대 256,000바이트, 중앙 API 전체 제한 시간 80초, 웹 제한 시간 90초
- 회원별 동시 1건, API 프로세스 기준 1분당 5건. 다중 인스턴스 공통 한도는 후속 원장 연결 필요
- 중앙 API의 사용자 경로는 위 제한에 더해 멤버십 등급별 하루 한도(초안·첨삭, KST 자정 초기화)를 AI 서비스 호출 전에 검사한다. 결과를 받았거나 모델을 호출한 뒤 실패한 요청을 센다([멤버십 계약](membership.md), ADR-0149·0157)
- GMS 모델 기본값: `gpt-6.1-sol`
- GMS 요청: Responses API, `input`·`instructions`, `text.format` 구조화 출력, `store=false`, reasoning effort `low`
- GMS 기본 주소는 `https://gms.ssafy.io/gmsapi/api.openai.com/v1`이며 이 HTTPS 호스트와 경로만 허용
- 최초 생성, 조건부 내용 보정(축약 균형 시 최대 2회)과 출력 한도 복구는 AI 서비스의 75초 제한 시간을
  함께 사용
- 응답 `status=incomplete`, `incomplete_details.reason=max_output_tokens`이고 기본값보다 큰 예산을 줄 수
  있으면 같은 입력을 전체 요청에서 한 번만
  4,000토큰 이상으로 복구 호출한다. 복구 뒤 내용 보정이 필요하면 늘린 예산을 유지하되 추가 복구 호출은
  하지 않는다. 정상 호출의 기본 예산은 유지하며 최대 예산은 12,000토큰이다.
- 출력 한도 복구 외 공급자 오류 자동 재시도·다른 모델 자동 전환 없음

## 오류

| 코드 | HTTP | 처리 |
| --- | ---: | --- |
| `COVER_LETTER_AI_NOT_CONFIGURED` | 503 | 키 또는 내부 토큰을 설정하고 재시작 |
| `COVER_LETTER_AI_UNAVAILABLE` | 503 | 현재 답변을 유지하고 잠시 후 수동 재요청 |
| `COVER_LETTER_AI_RATE_LIMITED` | 429 | 자동 반복 없이 대기 후 수동 재요청 |
| `AI_DAILY_LIMIT_EXCEEDED` | 429 | 등급별 하루 한도 초과. AI 서비스를 호출하지 않음. `details`의 `resetsAt` 이후 또는 PLUS 이용권으로 재요청 |
| `COVER_LETTER_AI_ALREADY_RUNNING` | 409 | 진행 중 요청 완료·취소 뒤 다시 요청 |
| `COVER_LETTER_AI_LENGTH_TARGET_NOT_MET` | 502 | 전체 축약·균형 보정 뒤에도 허용 길이를 충족하지 못함. 결과 미적용, 수동 재요청 |
| `COVER_LETTER_AI_JOB_CONTEXT_NOT_MET` | 502 | 1회 보정 후에도 실제 공고 근거 또는 저장 경험 연결 누락. 결과 미적용 |
| `COVER_LETTER_AI_POSTING_NOT_FOUND` | 422 | 선택한 공고가 현재 공고 저장소에 없음. 공고 다시 선택 |
| `COVER_LETTER_AI_POSITION_NOT_FOUND` | 422 | 직무가 선택한 공고에 속하지 않음. 공고·직무 다시 선택 |
| `COVER_LETTER_AI_POSTING_UNAVAILABLE` | 503 | 공고 저장소 조회 실패. 현재 답변을 유지하고 잠시 후 재요청 |
| `COVER_LETTER_AI_OUTPUT_TRUNCATED` | 502 | 1회 복구 후에도 출력 한도로 중단됐거나 이미 최대 예산임. 부분 결과 미적용, 수동 재요청 |
| `COVER_LETTER_AI_SCHEMA_MISMATCH` | 502 | 구조화 응답 검증 실패. 결과 미적용, 수동 재요청 |
| `COVER_LETTER_AI_CONTENT_FILTERED` | 502 | 공급자 안전 필터·거부로 중단. 문항·경험 확인 |
| `COVER_LETTER_AI_PROVIDER_REJECTED` | 502 | 공급자가 요청을 거부함. 오류 ID로 서버 기록 확인 |
| `COVER_LETTER_AI_INVALID_REQUEST` | 502 | 중앙 API와 AI 서비스의 요청 계약 불일치. 오류 ID로 서버 기록 확인 |
| `COVER_LETTER_AI_INTERNAL_ERROR` | 502 | 모델 호출·결과 변환 중 예상 밖 내부 오류. 오류 ID로 실패 단계·예외 유형 확인 |
| `COVER_LETTER_AI_INVALID_OUTPUT` | 502 | 결과 미적용, 다시 생성 또는 직접 작성 |

중앙 API는 AI 요청마다 임의 UUID 오류 ID를 만들고 `X-Request-ID` 헤더와 오류 응답의
`details.requestId`로 반환한다. API·AI 로그에는 오류 ID, 실패 단계, 공급자 HTTP 상태,
Responses 상태·중단 이유, 출력·추론 토큰 수, 실패 단계·예외 클래스만 남기며 문항·경험·답변·공급자 오류
본문은 남기지 않는다. 계약 미충족 로그에는 호출 횟수, 글자 수, 공고 근거·경험 근거·부족 정보 개수만
추가하고 원문은 남기지 않는다. 요청 스키마 오류는 입력값과 오류 메시지를 제외한 필드 경로·오류 유형만
최대 20개까지 기록한다.
웹은 실패 유형별 안내와 오류 ID를 표시해 사용자 제보와 서버 기록을 대조할 수 있게 한다.

## 환경 변수

| 변수 | 위치 | 설명 |
| --- | --- | --- |
| `GMS_API_KEY` | AI 전용 환경 | SSAFY GMS 팀 키. 웹·중앙 API에 제공하지 않음 |
| `GMS_BASE_URL` | AI 전용 환경 | 기본 GMS OpenAI 호환 주소. HTTPS `gms.ssafy.io/gmsapi/api.openai.com/v1`만 허용 |
| `GMS_COVER_LETTER_MODEL` | AI 전용 환경 | 기본 `gpt-6.1-sol`, 필요하면 검증한 모델 ID 지정 |
| `COVER_LETTER_AI_INTERNAL_TOKEN` | API·AI 환경 | 두 서비스만 공유하는 환경별 32자 이상 토큰 |
| `COVER_LETTER_AI_URL` | API 환경 | AI 내부 주소. 로컬 분리 실행은 `http://localhost:8000` |
| `POSTING_CATALOG_URL` | API 환경 | 중앙 API가 실제 공고 상세를 조회하는 AI 공고 서비스 주소 |

실제 키가 없는 테스트는 고정 합성 응답만 사용한다. 키 등록 뒤 실제 모델 품질·지연·토큰·크레딧과
공급자 보존 조건을 후속 측정하기 전에는 운영 검증 완료로 표시하지 않는다.
