# ADR-0176: 자소서 AI를 GPT-6.1 Sol Responses API로 전환

- **상태:** 승인
- **날짜:** 2026-11-16
- **결정자:** 김영빈

## 배경

자소서 초안·첨삭은 ADR-0091에 따라 SSAFY GMS의 `gpt-5.4-nano` Chat Completions API를
사용해 왔다. 사용자는 자소서 품질을 높이기 위해 GMS가 제공하는 `gpt-6.1-sol`로 교체하고,
GMS `/responses` 예시와 OpenAI Responses API 계약을 적용하라고 명시했다.

2026-11-16 GMS 화면에서 `gpt-6.1-sol` 지원과 호출당 20 Credit을 확인했다. 같은 화면의
`gpt-5.4-nano`는 4 Credit이므로 호출 단위 안내값은 5배다. 모델 교체는 품질·지연·1차 분량 성공률을
자동으로 보장하지 않으므로 EXP-0187에서 기존 계약 회귀와 실제 호출을 구분해 검증한다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| `gpt-5.4-nano` Chat Completions 유지 | 현재 개발 활성화와 길이 복구 이력이 있음 | 사용자가 요청한 모델 품질 개선을 반영하지 않음 |
| `gpt-6.1-sol`을 Chat Completions로만 교체 | 요청·응답 변환이 작음 | 사용자가 제공한 Responses 경로와 모델의 현행 공식 계약을 따르지 않음 |
| GMS Responses API `gpt-6.1-sol`로 교체 | 사용자 지정 모델·경로 반영, 구조화 출력과 `store=false` 유지 | 호출당 안내 크레딧 5배, 응답 상태·출력 항목 변환 필요, 실제 품질·지연 후속 측정 필요 |

## 결정

세 번째 선택지를 채택하고 ADR-0091을 대체한다. 자소서 초안·첨삭만 AI 서비스에서 다음 계약으로
호출한다.

- `GMS_API_KEY`, `GMS_BASE_URL`, `GMS_COVER_LETTER_MODEL` 환경 변수만 사용하며 키를 브라우저·중앙
  API·저장소에 노출하지 않는다.
- 기본 주소는 `https://gms.ssafy.io/gmsapi/api.openai.com/v1`, 경로는 `POST /responses`, 기본 모델은
  `gpt-6.1-sol`로 고정한다. GMS 키를 같은 호스트의 다른 경로나 OpenAI 직접 주소로 보내지 않는다.
- 요청은 `instructions`, JSON 직렬화한 `input`, `text.format` JSON Schema, `store=false`,
  `reasoning.effort=low`, `max_output_tokens`를 사용한다.
- 응답은 `status=completed`와 `output[].content[].output_text`를 확인한 뒤 기존 Pydantic·UTF-16 길이·
  공고 근거·경험 ID 검증에 통과시킨다. `status=incomplete`의 `max_output_tokens`와 `content_filter`,
  `refusal`을 기존 출력 중단·안전 거절 오류로 구분한다.
- 다른 모델이나 OpenAI 직접 API로 자동 전환하지 않는다.

## 결과

- 외부 사용자 응답의 `model` 값과 합성 계약 테스트가 `gpt-6.1-sol`로 바뀐다.
- GMS 주소·키 격리, 서버 구조화 검증, 75초 공유 제한과 조건부 보정 횟수는 유지된다.
- 호출당 GMS 안내 크레딧이 4에서 20으로 늘어난다. EXP-0187에서 자동 계약 회귀를 기록하고, 실제
  GMS 비개인 합성 호출이 가능한 환경에서 품질·지연·토큰·크레딧을 별도로 측정한다.
- 개발 배포와 실제 사용자 자소서 품질은 코드·합성 테스트 통과와 구분한다.
