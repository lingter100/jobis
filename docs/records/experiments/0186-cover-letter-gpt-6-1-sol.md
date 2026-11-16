# EXP-0186: 자소서 GPT-6.1 Sol Responses 전환 검증

- **상태:** 완료 (계약 회귀 검증, 실제 GMS 호출 미실행)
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

## 6. 결과

| 조건 | 자소서 AI 집중 테스트 | 관련 소비자 계약 테스트 |
| --- | --- | --- |
| 기준선 | 39 passed, 1 warning, 1.38초 | 변경 전 별도 측정 없음 |
| 변경 | 39 passed, 1 warning, 0.39초 | API 36 passed, 웹 7 passed |

추가 결과:

- Ruff 검사와 포맷 검사 모두 통과했다.
- AI 전체 회귀는 2,473 passed, 10 skipped, 15 failed, 61 errors였다. 실패·오류는 변경 경로가 아닌
  Playwright 브라우저 미설치, Windows CP949 기본 디코딩, Python 3.14 이벤트 루프 호환 문제에서 발생했다.
- 로컬 `GMS_API_KEY`가 없어 실제 GMS 호출, 지연, 토큰, 크레딧 실측은 수행하지 않았다.

원본 결과 위치: pytest/Maven/Node 표준 출력과 각 테스트 소스. 시작 기준 SHA는 `7475a35f`이며 최종
코드 커밋은 이 기록과 같은 작업 브랜치에 남긴다.

## 7. 해석

Responses 요청·응답 직렬화로 바꾼 뒤에도 자소서 AI 집중 계약과 API·웹 소비자 계약이 모두 통과했다.
따라서 모델 ID, `/responses` 경로, 구조화 출력, 출력 한도·안전 거절 분류 변경은 저장소 수준 계약에서
호환된다. 실행 시간 차이는 단일 로컬 실행이며 성능 개선 근거로 사용하지 않는다.

## 8. 한계·위협 요인

- MockTransport 기반 검증이므로 GMS의 실제 Responses 구현과 모델 출력 품질을 직접 입증하지 않는다.
- 기준선과 변경 후 실제 모델을 같은 합성 입력·시드로 호출하지 못해 품질, 지연, 1차 성공률을 비교하지 못했다.
- GMS 화면의 호출당 20 Credit 표시는 확인했지만 실제 차감량을 측정하지 않았다.
- AI 전체 회귀 실패는 환경 요인으로 분류했으나, 별도 정상 환경에서 전체 통과를 재현하지 않았다.

## 9. 결론과 다음 행동

저장소 계약 기준으로 `gpt-6.1-sol` Responses 전환은 채택한다. 개발 환경에 GMS 키가 제공되면 비개인
합성 초안·첨삭으로 실제 성공률·지연·토큰·크레딧을 측정하고, 5배 크레딧 증가를 정당화할 품질 또는
재시도 감소가 확인되지 않으면 모델 선택을 다시 검토한다.
