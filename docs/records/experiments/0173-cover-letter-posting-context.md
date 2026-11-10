# EXP-0173: 자소서 실제 공고 문맥 연결

- **상태:** 완료 (합성 계약·병합 후 API 회귀 통과)
- **날짜:** 2026-11-10 (시작) ~ 2026-11-10 (로컬 회귀 완료)
- **영역:** ai
- **관련:** 커밋·MR·TS·ADR 링크

## 1. 목적·질문

자소서 생성 입력을 브라우저의 짧은 `jobContext` 문자열에서 서버가 검증한 실제 공고 문맥으로 바꾸고, 최초 생성과 조건부 1회 보정에 같은 공고·경험 연결 기준을 적용할 때 계약 회귀 없이 근거성이 강화되는지 확인한다.

질문은 다음과 같다.

1. 브라우저가 공고 원문을 주입하지 않고 `postingId`와 `positionId`만 전달해도 중앙 API가 실제 수집 공고를 조회·검증할 수 있는가?
2. AI 입력과 출력에서 공고 근거 ID와 경험 근거 ID를 제한하면 존재하지 않는 공고·경험을 정상 결과로 채택하지 않을 수 있는가?
3. 분량 또는 공고·경험 연결이 부족한 경우에만 기존 75초 시간 예산 안에서 보정 호출을 최대 한 번 수행하는가?

## 2. 가설

- 서버 조회 공고만 AI 입력으로 구성하면 브라우저가 임의 공고 본문을 주입하는 경로를 제거할 수 있다.
- 실제 공고 원문 블록에 서버 생성 ID를 붙이고 모델 출력의 ID를 다시 검증하면 공고 반영 여부를 최소한의 기계적 계약으로 판정할 수 있다.
- 초안과 첨삭 지시를 분리하고, 유효한 공고 근거·경험 근거가 없을 때 기존 길이 부족 조건과 합쳐 한 번만 보정하면 정상 요청은 추가 호출 없이 유지된다.

## 3. 방법

- 비교 대상(기준선 포함): `origin/develop`의 기존 `jobContext` 기반 생성과 변경 후 서버 조회 `jobPosting` 기반 생성
- 바꾼 변수: 중앙 API의 공고 조회·소유 계약, AI 입력 스키마, draft/revise 지시, 보정 판정 조건
- 고정한 조건: GMS 모델 `gpt-5.4-nano`, `reasoning_effort=low`, 최대 2회 호출, 호출 전체 75초, UTF-16 길이 계산, 경험 최대 20건
- 지표 정의: 관련 자동 테스트 통과 수, 최초 정상 결과의 GMS 호출 수, 부족 결과의 최대 호출 수, 알 수 없는 공고/직무/근거 ID 거부 여부, 전체 요청에 공고 원문이 브라우저에서 전달되는지 여부
- 표본 수: AI 단위 테스트 전체와 API·웹의 자소서 AI 관련 테스트 전체

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 개발 PC, 실제 GMS 호출 없음 |
| 소프트웨어 | Python/pytest, Temurin 21.0.13+9, Maven 3.9.9, Java/Spring Boot, Node/Vitest |
| 모델·체크포인트 | `gpt-5.4-nano` 계약을 MockTransport로 검증 |
| 데이터 버전·해시 | 기준선 `a2335f0c`, 통합 검증 기준 `2c88fdb8` (`origin/develop`) |
| 시드 | 결정적 mock 응답, 별도 난수 없음 |

## 5. 실행 절차

다시 실행할 수 있는 명령과 코드 커밋.

```bash
cd services/ai && uv run pytest tests/ai/test_cover_letter.py -q
cd services/ai && uv run ruff check app/ai/cover_letter.py tests/ai/test_cover_letter.py
cd services/api && mvn test -Dtest='CoverLetterAi*Test,CoverLetterPostingGatewayTest'
cd services/api && mvn test
cd apps/web && node --test tests/personal/cover-letter-ai.test.mjs
cd apps/web && npm.cmd run lint -- src/features/cover-letter/ai-api.ts src/features/cover-letter/components/CoverLetterEditor.tsx
cd apps/web && npm.cmd run build
```

## 6. 결과

| 조건 | 공고·경험·보정 계약 | 회귀 검증 |
| --- | --- | --- |
| 기준선 `a2335f0c` | 브라우저가 `jobContext` 제목 문자열만 전송, 공고 근거 ID 없음, 분량 미달만 1회 확장 | AI 대상 24건 통과, 0.31초 |
| 변경 | 서버가 `postingId`·`positionId`로 실제 공고 상세 조회, 알 수 없는 공고·직무·공고 근거 ID 거부, 정상 결과 1회 호출·부족 결과 최대 2회 | AI 대상 29건 통과, 0.33초; API 자소서 대상 18건 및 병합 후 전체 807건 통과; Ruff·ESLint·Prettier 통과; 웹 비브라우저 6건 및 Next 정적 56페이지 빌드 통과 |

원본 결과 위치: 이 문서의 실행 명령 출력과 `services/ai/tests/ai/test_cover_letter.py`,
`services/api/src/test/java/com/jobis/api/coverletterai/`,
`apps/web/tests/personal/cover-letter-ai.test.mjs`

## 7. 해석

- 실제 공고가 연결된 정상 합성 응답은 GMS 호출 1회로 유지됐다.
- 분량 미달·초과, 공고 근거 누락, 경험 연결 누락은 한 보정 요청의 `correction.reasons`로 합쳐지며 전체 호출은 2회를 넘지 않았다.
- 보정 후에도 공고 근거나 경험 근거가 없으면 `COVER_LETTER_AI_JOB_CONTEXT_NOT_MET`로 실패해 정상 제안으로 표시되지 않았다.
- 중앙 API가 공고 원문을 직접 조회하고 브라우저의 `jobContext`는 무시하므로 임의 공고 본문 주입 경로가 없다.
- 현재 공고 상세의 검증된 구조는 회사·공고·직무 메타데이터와 수집 원문이다. 업무·자격의 별도 구조 필드가 없을 때는 검수 전 GPU 분석값을 사용하지 않고 실제 원문 전체를 `posting-description` 근거로 전달한다.

## 8. 한계·위협 요인

- 실제 GMS 호출은 수행하지 않아 공고 반영 품질, 글자 수 1차 성공률, 지연과 토큰 증가는 아직 실측하지 않았다.
- API 검증에는 시스템 설치 대신 공식 배포본 Temurin 21.0.13+9와 Maven 3.9.9를 임시 경로에 풀어 사용했다. JDK SHA-256과 Maven SHA-512는 배포처 제공값과 일치했으며 검증 후 임시 파일은 제거한다.
- 웹 브라우저 테스트 1건은 저장소가 지정한 Chromium 실행 파일이 없어 실행되지 않았다. 같은 파일의 비브라우저 계약 6건, ESLint와 정적 빌드는 통과했다.
- AI 전체 회귀는 기존 Windows 실행 환경의 Playwright 미설치, 기본 CP949 읽기, Python 3.14 이벤트 루프 충돌 때문에 2,337건 통과 뒤 실패했다. 변경 대상 집중 테스트 29건은 통과했다.
- `matchedJobRequirementIds`는 모델의 구조화 근거 선언을 서버가 허용 ID로 제한하는 계약이다. 독립 사람 평가 없이 실제 문장의 의미적 공고 반영 품질을 증명하지 않는다.

## 9. 결론과 다음 행동

서버 조회 공고 문맥, draft/revise 분리 지시, 분량·공고·경험 연결 조건부 1회 보정은 합성 계약에서 의도대로 동작했고 최신 `origin/develop` 병합 후 API 전체 회귀도 통과했다. 개발 병합·배포 후 실제 GMS 표본에서 1차 성공률·보정률·지연·토큰을 별도로 측정한다.
