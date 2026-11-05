# EXP-0157: 자소서 AI 초안 생성과 첨삭 계약 검증

- **상태:** 완료 (계약·합성 검증, 실모델 측정 후속)
- **날짜:** 2026-11-03 (시작) ~ 2026-11-03 (완료)
- **영역:** ai
- **관련:** WF-CL-07, WF-CL-13, WF-CL-15, ADR-0004 후속 결정

## 1. 목적·질문

확인한 지원 문항, 회원이 저장한 경험, 현재 답변과 글자 수 제한을 서버에서만 OpenAI에 전달해
자기소개서 초안과 첨삭안을 만들 수 있는지 검증한다. 모델 결과가 허용 글자 수를 넘거나 저장하지
않은 경험을 근거로 제시할 때 중앙 API가 그대로 화면에 전달하지 않는지도 확인한다.

## 2. 가설

`gpt-5.4-mini`에 구조화 출력 계약을 적용하고 AI 서비스에서 길이·근거 ID를 다시 검증하면, 고정
합성 입력의 초안·첨삭 응답 100%가 스키마를 만족하고 답변 길이가 지정 한도 이내이며 존재하지
않는 경험 ID는 응답 근거에서 제거된다. 브라우저에는 OpenAI 키와 저장 경험 원문을 직접 조회하는
경로가 생기지 않는다.

## 3. 방법

- 비교 대상(기준선 포함): 현재 develop의 `AI 초안 생성` 버튼(문항 확인만 시작, 모델 호출·생성
  결과 없음)과 변경 후 중앙 API → AI 서비스 → OpenAI Responses API 계약.
- 바꾼 변수: 자소서 생성·첨삭 내부 라우트, OpenAI 어댑터, 중앙 API의 회원 경험 결합, 편집기
  미리보기·명시 적용 UI.
- 고정한 조건: 같은 합성 문항 2개, 합성 경험 2개, 초안 한도 700자, 첨삭 한도 500자,
  `store=false`, 모델 ID `gpt-5.4-mini`.
- 지표 정의: 구조화 응답 성공률, 글자 수 한도 준수율, 존재하는 경험 ID만 남는 비율, 인증·CSRF
  차단 여부, 테스트 중 실제 외부 API 호출 수. 실제 키가 없으므로 비용·실지연은 미측정으로 남긴다.
- 표본 수: OpenAI 응답을 고정한 AI 단위 계약 5건, 중앙 API 통합 계약 5건, 웹 요청·적용 계약
  5건 이상. 실제 모델 표본은 키 등록 후 별도 후속 측정한다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 개발 PC, CPU 실행 |
| 소프트웨어 | Python 3.11 이상, FastAPI, httpx, Java 21/Spring Boot, Node.js 24 |
| 모델·체크포인트 | OpenAI API ID `gpt-5.4-mini`; 테스트는 고정 합성 응답 |
| 데이터 버전·해시 | 저장소 `origin/develop` `f7554d1f`; 개인 자료 원문 미사용 |
| 시드 | 외부 모델 미호출 계약 테스트라 해당 없음 |

## 5. 실행 절차

다시 실행할 수 있는 명령과 코드 커밋.

```bash
cd services/ai
python -m ruff check app/ai/cover_letter.py app/ai/cover_letter_router.py tests/ai/test_cover_letter.py
PYTHONUTF8=1 python -m pytest -q

cd ../api
mvn -Dtest=CoverLetterAiIntegrationTest,CoverLetterAiGatewayTest,CoverLetterAiUsageGuardTest test
mvn test

cd ../../apps/web
node --test tests/personal/cover-letter-ai.test.mjs
node --test <rg --files tests -g '*.test.mjs' 결과>
npm run lint -- --max-warnings=0
npm run build
```

검증 대상 구현 커밋은 이 문서의 결과 반영 커밋보다 앞선 같은 브랜치의 `ai`, `api`, `web`
기능 커밋으로 고정한다. Windows 기본 로캘에서는 기존 데이터셋 테스트 한 건이 UTF-8 파일을
CP949로 읽어 실패하므로 전체 AI 회귀는 `PYTHONUTF8=1` 조건으로 다시 실행했다.

## 6. 결과

| 조건 | 생성·첨삭 계약 | 안전 경계 |
| --- | --- | --- |
| 기준선 | 모델 호출 0건, 생성 결과 0건 | 버튼은 지원 문항 확인만 시작 |
| 변경 | 집중 계약 24건 통과(AI 9, API 10, 웹 5) | 구조화 출력·UTF-16 글자 수·회원 소유 경험·인증/CSRF의 고정 합성 검증 전부 통과 |

- 전체 회귀: AI `1419 passed, 10 skipped`, API `227 passed`, 웹 `93 passed`.
- 정적 검증: 변경 AI 파일 Ruff 통과, 웹 ESLint 통과, Next.js 정적 빌드 46개 경로 통과.
- 테스트 중 실제 OpenAI 호출 수: 0건. `OPENAI_API_KEY`가 없는 상태에서 외부 호출 없이 고정 응답과
  내부 HTTP 계약만 검증했다.
- 고정 합성 사례에서 구조화 응답 성공률, 지정 글자 수 준수율, 회원 소유 경험 ID 보존율은 모두
  100%였다. 이 비율은 실제 모델 품질 지표가 아니라 작성한 계약 사례에 한정한다.

원본 결과 위치:

- AI: `services/ai/tests/ai/test_cover_letter.py`
- API: `services/api/src/test/java/com/jobis/api/coverletterai/`
- 웹: `apps/web/tests/personal/cover-letter-ai.test.mjs`
- Maven Surefire: `services/api/target/surefire-reports/` (로컬 생성, 커밋 제외)

## 7. 해석

브라우저가 OpenAI 키나 경험 원문을 직접 다루지 않고 중앙 API가 로그인 회원의 최신 경험만 골라
AI 서비스에 전달하는 경계를 만들었다. 모델 출력은 JSON 스키마로 제한한 뒤 AI 서비스와 중앙 API가
길이와 경험 ID를 다시 검사한다. 화면은 결과를 자동 덮어쓰지 않고 사용자가 확인 후 적용하도록 하며,
요청 뒤 문항·답변·글자 수가 바뀐 늦은 응답도 적용하지 않는다.

## 8. 한계·위협 요인

- API 키가 없어 실제 `gpt-5.4-mini` 응답 품질, 지연, 토큰 사용량과 비용은 측정하지 않았다.
- 고정 합성 응답 검증은 모델이 사실과 다른 내용을 문장 안에 생성하는 의미 오류를 증명하지 못한다.
- 회원별 분당 5회·동시 1회 제한은 현재 API 프로세스 메모리 기준이다. 다중 인스턴스 전역 제한은
  공유 저장소 기반 제한기로 교체해야 한다.
- 저장 경험은 최신 20건과 필드별 제한 길이만 전달한다. 더 오래된 경험 선택 UX와 검색은 후속이다.
- Windows 기본 로캘 전체 AI 회귀의 CP949 실패는 이번 변경과 무관한 기존 테스트 환경 제약이며,
  UTF-8 모드에서 전체 통과를 확인했다.

## 9. 결론과 다음 행동

서버 키 기반 자소서 초안·첨삭 계약과 화면 적용 경계는 합성·회귀 검증 기준으로 완료했다. 키 등록
후 개인정보가 없는 승인 표본으로 실제 모델의 한도 준수율, 근거 적합성, P50/P95 지연과 토큰·비용을
같은 조건에서 별도 EXP로 측정한다. 실제 모델 검증 전에는 품질·비용 완료로 보고하지 않는다.
