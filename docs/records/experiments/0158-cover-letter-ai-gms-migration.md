# EXP-0158: 자소서 AI GMS 전환 계약 검증

- **상태:** 완료 (계약·회귀, 실모델 후속)
- **날짜:** 2026-11-05 (시작) ~ 2026-11-05 (완료)
- **영역:** ai
- **관련:** ADR-0087, EXP-0157 후속

## 1. 목적·질문

자소서 초안·첨삭 공급자 호출을 OpenAI 직접 Responses API에서 SSAFY GMS의 OpenAI 호환
Chat Completions API로 바꿔도 기존 구조화 결과, 글자 수 제한, 근거 ID 검증과 오류 계약이
유지되는지 확인한다.

## 2. 가설

GMS 문서가 제시한 기본 주소, Bearer 팀 키, `gpt-5.4-nano` 모델과 `/chat/completions` 경로를
사용하고 OpenAI 호환 `response_format.json_schema`를 적용하면, 외부 호출을 하지 않는 고정 합성
계약 테스트에서 기존과 같은 결과 검증을 모두 통과한다. 키 이름을 GMS 전용으로 분리하면 GMS 키가
OpenAI 직접 주소로 전송되는 구성 오류도 차단된다.

## 3. 방법

- 비교 대상(기준선 포함): 현재 `origin/develop`의 OpenAI Responses API 어댑터와 GMS Chat
  Completions API 어댑터.
- 바꾼 변수: 공급자 기본 주소, API 경로와 요청·응답 형식, 서버 환경 변수 이름, 기본 모델.
- 고정한 조건: 같은 합성 문항·경험·길이 제한, 같은 출력 JSON 스키마와 애플리케이션 후처리,
  자동 재시도 없음.
- 지표 정의: 집중 계약 테스트 통과 수, 요청 URL·인증·모델·구조화 출력 설정 검증 여부,
  기존 오류 매핑과 UTF-16 길이 제한 회귀 여부, 실제 외부 호출 수.
- 표본 수: AI 집중 계약 테스트 6건 이상을 변경 전후 각각 1회, 전체 AI 회귀 1회.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 개발 PC, CPU 실행 |
| 소프트웨어 | Python 3.11 이상, FastAPI, httpx, pytest |
| 모델·체크포인트 | GMS 모델 ID `gpt-5.4-nano`; 테스트는 고정 합성 응답 |
| 데이터 버전·해시 | `origin/develop` `35d3b810`; 개인 자료 원문 미사용 |
| 시드 | 외부 모델 미호출 계약 테스트라 해당 없음 |

## 5. 실행 절차

다시 실행할 수 있는 명령과 코드 커밋.

```bash
cd services/ai
.venv/Scripts/python.exe -m pytest -q tests/ai/test_cover_letter.py
.venv/Scripts/python.exe -m ruff check app/ai/cover_letter.py app/ai/cover_letter_router.py tests/ai/test_cover_letter.py
PYTHONUTF8=1 .venv/Scripts/python.exe -m pytest -q

cd ../api
mvn '-Dtest=CoverLetterAiIntegrationTest,CoverLetterAiGatewayTest,CoverLetterAiUsageGuardTest' test

cd ../../apps/web
node --test tests/personal/cover-letter-ai.test.mjs
```

## 6. 결과

| 조건 | 집중 AI 계약 | 요청·안전 계약 |
| --- | --- | --- |
| 기준선: OpenAI Responses | 7 passed, 1 warning, 1.47초 | 기존 구조화 출력·길이·근거·인증·429 계약 통과 |
| 변경: GMS Chat Completions | 9 passed, 1 warning, 0.26초 | GMS URL·Bearer·모델·JSON schema와 비-GMS 주소 차단 포함 통과 |

- Ruff: 변경 AI 파일 3개 통과.
- AI 전체 회귀: Windows 기본 CP949에서 기존 데이터셋 테스트 1건이 `UnicodeDecodeError`로 실패해
  EXP-0157과 같은 `PYTHONUTF8=1` 조건으로 재실행했고 `1425 passed, 10 skipped, 1 warning`.
- 웹 자소서 계약: `5 passed`.
- API 자소서 계약: 로컬에 Maven과 Maven Wrapper가 없어 실행하지 못했다. CI에서 실행할 검증으로
  남기며 기존 `target` 결과를 현재 변경의 증거로 재사용하지 않았다.
- 실제 GMS 호출 수: 0건. 팀 키를 코드·테스트·문서에 입력하지 않았다.
- 집중 테스트 실행 시간은 표본 1회이고 테스트 수와 프로세스 예열 조건이 달라 성능 개선 근거로
  사용하지 않는다.

원본 결과 위치:

- AI: `services/ai/tests/ai/test_cover_letter.py`
- API: `services/api/src/test/java/com/jobis/api/coverletterai/`
- 웹: `apps/web/tests/personal/cover-letter-ai.test.mjs`

## 7. 해석

GMS가 안내한 Chat Completions 계약으로 요청·응답 형식을 바꿔도 애플리케이션의 구조화 결과 검증,
UTF-16 길이 제한, 저장 경험 ID 필터와 오류 매핑은 고정 합성 사례에서 유지됐다. 전용 환경 변수와
호스트 제한으로 기존 `OPENAI_API_KEY`를 읽지 않고 GMS 키를 비-GMS 주소에 보내는 구성도 거부한다.
가설은 합성 계약 범위에서 채택한다.

## 8. 한계·위협 요인

- 실제 GMS 키를 사용하지 않아 `gpt-5.4-nano`의 구조화 출력 지원, 한국어 품질, 지연, 토큰·크레딧
  사용량과 공급자 보존 조건은 확인하지 않았다.
- 집중 테스트는 고정 응답이라 모델이 스키마를 어기거나 사실을 만들 가능성을 측정하지 않는다.
- 로컬 Maven 부재로 API 집중 테스트를 실행하지 못했으며 CI 결과 확인이 필요하다.
- Windows 기본 로캘 실패는 이번 변경과 무관한 기존 테스트 환경 제약이며 UTF-8 모드에서만 전체
  회귀 통과를 확인했다.

## 9. 결론과 다음 행동

코드·계약 기준으로 SSAFY GMS Chat Completions 전환을 채택한다. CI 통과 뒤 개발 서버의 AI 전용
환경 파일에 새 GMS 키·주소·모델을 등록하고, 비개인 합성 입력으로 실제 응답과 GMS 크레딧 차감을
확인한다. 실제 모델 측정 전에는 배포 기능 활성화나 품질 검증 완료로 보고하지 않는다.
