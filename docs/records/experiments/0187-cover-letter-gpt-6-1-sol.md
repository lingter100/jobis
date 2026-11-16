# EXP-0187: 자소서 GPT-6.1 Sol Responses 전환 검증

- **상태:** 완료 (계약 회귀 검증, 실제 GMS 합성 초안·첨삭 각 1건)
- **날짜:** 2026-11-16 (시작) ~ 2026-11-16 (완료)
- **영역:** ai
- **관련:** ADR-0176

## 1. 목적·질문

자소서 초안·첨삭의 SSAFY GMS 호출을 기존 Chat Completions `gpt-5.4-nano`에서 Responses API
`gpt-6.1-sol`로 전환했을 때 기존 구조화 출력·분량·근거·실패 분류 계약을 유지할 수 있는지 확인한다.
실제 GMS 호출이 가능한 환경에서는 비개인 합성 입력으로 응답 성공, 지연, 토큰과 크레딧 변화를 후속
측정한다.

## 2. 가설

Responses API의 `input`, `text.format`, `max_output_tokens`, `reasoning.effort` 계약으로 어댑터를
교체하면 기존 자동 테스트의 의미를 유지하면서 `gpt-6.1-sol`을 사용할 수 있다. 다만 GMS 안내 기준
호출당 크레딧은 `gpt-5.4-nano` 4에서 `gpt-6.1-sol` 20으로 5배이므로, 실제 품질·1차 성공률 개선을
측정하지 않은 상태에서 비용 효율이 좋아졌다고 결론 내리지 않는다.

## 3. 방법

- 비교 대상(기준선 포함): 현재 `origin/develop`의 GMS Chat Completions `gpt-5.4-nano` 계약과 변경 후
  GMS Responses `gpt-6.1-sol` 계약.
- 바꾼 변수: 모델 ID, 공급자 경로(`/chat/completions` → `/responses`), 요청·응답 직렬화 형식.
- 고정한 조건: GMS 전용 키·HTTPS 호스트 제한, `store=false`, reasoning effort `low`, 75초 공유 제한,
  UTF-16 최소 90%·목표 97%·최대 100%, 구조화 JSON Schema, 조건부 길이·내용 보정 횟수.
- 지표 정의: 집중 계약 테스트 통과 수와 시간, 전체 AI 테스트 통과 수, 요청 경로·본문 계약, 완료·출력
  한도·안전 거절 분류, 실제 GMS 성공률·지연·토큰·크레딧(실제 호출을 수행한 경우).
- 표본 수: 자동 계약 테스트 전체. 실제 GMS는 비개인 합성 초안·첨삭 각 1건 이상을 목표로 하되,
  개발 키·배포 환경에 접근할 수 없으면 미실행으로 분리한다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 개발 PC |
| 소프트웨어 | Python 프로젝트 고정 의존성, pytest, httpx MockTransport, Temurin 21.0.13, Maven 3.10.0 |
| 모델·체크포인트 | 기준 `gpt-5.4-nano`, 변경 `gpt-6.1-sol`; GMS 제공 버전 |
| 데이터 버전·해시 | 합성 테스트 픽스처와 변경 시작 시 `origin/develop` `7475a35f` |
| 시드 | 자동 테스트 고정 합성 응답; 실제 공급자 시드 미고정 |

## 5. 실행 절차

PowerShell에서 아래 명령을 실행한다. API 테스트는 Java 21과 Maven 3.10.0을 사용했다.

```bash
cd services/ai
uv run pytest tests/ai/test_cover_letter.py -q
uv run ruff check app/ai/cover_letter.py tests/ai/test_cover_letter.py
uv run ruff format --check app/ai/cover_letter.py tests/ai/test_cover_letter.py
uv run pytest -q

cd apps/web
npm.cmd exec -- node --test tests/personal/cover-letter-ai.test.mjs

cd services/api
mvn.cmd -Dtest="CoverLetterAiGatewayTest,CoverLetterAiIntegrationTest,MembershipIntegrationTest,MembershipRefundIntegrationTest" test
```

실제 GMS 호출은 같은 작업 브랜치의 점검 스크립트로 Windows 개발 PC에서 실행했다. 팀 키는 해당 PowerShell
세션의 환경 변수로만 전달하고 파일·기록에 남기지 않았다. 입력은 스크립트에 고정된 비개인 합성 공고 1건과
경험 2건이며, 문항 한도는 700자(허용 630~700자, 목표 679자)다.

```bash
cd services/ai
uv run python scripts/cover_letter_live_check.py
```

## 6. 결과

| 조건 | 자소서 AI 집중 테스트 | 관련 소비자 계약 테스트 |
| --- | --- | --- |
| 기준선 | 39 passed, 1 warning, 1.38초 | 변경 전 별도 측정 없음 |
| 변경 | 39 passed, 1 warning, 0.39초 | API 36 passed, 웹 7 passed |

추가 결과:

- Ruff 검사와 포맷 검사 모두 통과했다.
- AI 전체 회귀는 2,473 passed, 10 skipped, 15 failed, 61 errors였다. 실패·오류는 변경 경로가 아닌
  Playwright 브라우저 미설치, Windows CP949 기본 디코딩, Python 3.14 이벤트 루프 호환 문제에서 발생했다.
- 계약 회귀 검증 시점에는 로컬 `GMS_API_KEY`가 없어 실제 GMS 호출을 수행하지 못했다. 같은 날 팀 키를
  로컬 세션의 환경 변수로 전달해 아래 실제 호출을 추가로 실행했다.

실제 GMS 합성 호출(2026-11-16, `gpt-6.1-sol`, Responses API):

| 사례 | 결과 | 전체 소요 | GMS 호출 | 호출별 지연 | 입력 토큰 | 출력(추론) 토큰 | 최종 길이 | 내용 보정 |
| --- | --- | ---: | ---: | --- | --- | --- | ---: | --- |
| 초안·공고 연결 | 성공 | 22.6초 | 2 | 13.8초, 8.8초 | 1,098 / 1,892 | 821(30) / 790(32) | 680자 | 1회 |
| 첨삭·공고 연결 | 성공 | 23.1초 | 2 | 13.3초, 9.8초 | 1,170 / 1,873 | 816(43) / 764(25) | 659자 | 1회 |

- 네 호출 모두 HTTP 200, `status=completed`였고 출력 한도 중단·안전 거절·공급자 거부는 없었다.
- 두 결과 모두 저장 경험 2건과 공고 근거(초안 8개, 첨삭 7개 ID)를 연결했고 부족 정보는 0건이었다.
- 두 사례 모두 최초 답변이 계약을 한 번에 충족하지 못해 내용 보정 호출이 1회씩 실행됐다. 실행 당시
  스크립트는 보정 사유와 최초 답변 길이를 출력하지 않아 사유를 확정하지 못했다. 모델이 돌려준 구성 이유가
  두 건 모두 중복 표현 축소였으므로 최대 길이 초과로 추정한다.
- 호출 수 기준 GMS 안내 크레딧은 4건 × 20 = 80(추정)이며, GMS 화면의 실제 차감은 확인하지 않았다.

원본 결과 위치: pytest/Maven/Node 표준 출력과 각 테스트 소스. 실제 GMS 수치는 점검 스크립트의 표준
출력에서 옮겼으며 답변 원문은 기록하지 않았다. 시작 기준 SHA는 `7475a35f`이며 최종 코드 커밋은 이 기록과
같은 작업 브랜치에 남긴다.

## 7. 해석

Responses 요청·응답 직렬화로 바꾼 뒤에도 자소서 AI 집중 계약과 API·웹 소비자 계약이 모두 통과했다.
따라서 모델 ID, `/responses` 경로, 구조화 출력, 출력 한도·안전 거절 분류 변경은 저장소 수준 계약에서
호환된다. 실행 시간 차이는 단일 로컬 실행이며 성능 개선 근거로 사용하지 않는다.

실제 GMS도 Responses 요청(`text.format` 구조화 출력, `reasoning.effort=low`, `store=false`)을 수락했고,
응답은 기존 Pydantic·UTF-16 길이·공고 근거·경험 ID 검증을 통과했다. 추론 토큰은 호출당 25~43개여서
기본 출력 예산 2,000토큰 안에서 중단 없이 끝났고, 전체 소요 22.6~23.1초는 AI 서비스의 75초 제한 안이다.
다만 두 건 모두 보정 호출이 필요해 요청당 GMS 호출이 2건이었다. 이 표본의 1차 계약 충족은 0/2이며,
안내 크레딧 기준으로는 요청당 40이다. 호출당 크레딧 증가에 더해 보정 빈도가 비용과 지연을 좌우한다.

## 8. 한계·위협 요인

- 자동 테스트는 MockTransport 기반이다. 실제 GMS 표본은 같은 합성 공고·경험의 초안·첨삭 각 1건(700자)뿐이라
  성공률, 지연 분포, 다른 글자 수 한도에서의 동작을 추정할 수 없다. 답변 품질은 별도 기준으로 평가하지 않았다.
- 보정 사유와 최초 답변 길이를 기록하지 못했다. 실행 뒤 점검 스크립트가 두 값을 출력하도록 보강했다.
- 실제 호출은 로컬에서 AI 서비스 코드를 직접 실행한 것이다. 개발 서버 배포 뒤 중앙 API·웹을 거친 호출은
  확인하지 않았다.
- 기준선과 변경 후 실제 모델을 같은 합성 입력·시드로 호출하지 못해 품질, 지연, 1차 성공률을 비교하지 못했다.
- GMS 화면의 호출당 20 Credit 표시는 확인했지만 실제 차감량을 측정하지 않았다.
- AI 전체 회귀 실패는 환경 요인으로 분류했으나, 별도 정상 환경에서 전체 통과를 재현하지 않았다.

## 9. 결론과 다음 행동

저장소 계약과 실제 GMS 합성 초안·첨삭 각 1건 기준으로 `gpt-6.1-sol` Responses 전환은 채택한다. 개발
배포 뒤 서버 환경 변수의 모델 값과 중앙 API·웹 경로의 실제 호출을 확인한다. 이어서 보강한 점검 스크립트로
여러 글자 수 한도에서 1차 분량 충족률과 보정 사유, GMS 화면의 실제 차감 크레딧을 측정한다. 5배 크레딧
증가를 정당화할 품질 또는 보정·재시도 감소가 확인되지 않으면 모델 선택을 다시 검토한다.
