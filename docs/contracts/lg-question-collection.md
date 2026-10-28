# LG PC 문항 조회 계약

172번 / ADR-0059·0061. 일반 설치 앱은 173 후속이며, 현재 구현은 문항 확인 전용 실행 호스트다.
공고 수집·모델 추출은 변경하지 않는다. 기존 서버 수동 계약은 session-form-binding.md에 보존한다.

## 실행

Node 24와 저장소 의존성, Playwright Chromium 설치 후 저장소에서 실행한다.

```powershell
cd services/runner
npm ci
npx playwright install chromium
node src/local-questions.ts "https://k15b103.p.ssafy.io:28443/application-forms/?postingId=group%3Alg-1001393&positionId=group%3Alg-1001393-1"
```

전용 Jobis 창에 본인 계정으로 로그인하고 문항 자동 확인을 누른다. 공개 문항은 LG 로그인 없이
수집한다. `로그인 후 분량까지 확인`을 선택하거나 공개 문항 자체가 로그인을 요구할 때만 별도
탭에서 로그인한다. 이미 로그인했다면 분량도 자동 조회한다. 나머지 모집 분야 순회·저장·재조회는
자동이다. 세션은 창 종료 시 없어진다.
일반 브라우저에서는 저장 결과 조회만 가능하다. 웹 쿠키를 추출하거나 기존 Chrome 프로필을 복사하지 않는다.
기존 개발용 테스트 회원과 실제 LG 회원은 서로 다른 인증이다.

## API

본인 Jobis 세션과 CSRF가 필요하고 응답은 no-store다. 타 회원의 workspace는 404다.

- `POST /api/v1/application-form-workspaces` `{postingId,positionId}`: 기존 공고/직무 참조.
- `POST /api/v1/application-form-workspaces/{id}/local-questions/requests`: 요청 발급.
  `{requestId,applicationId,applicationUrl,expiresAt}`. 10분, 회원당 시간당 30개, 새 요청은 이전 revision을 대체한다.
- PC 연결 `jobisQuestionCollector({requestId,applicationUrl,includeAuthenticated?})`:
  includeAuthenticated는 선택적 boolean(기본 false). 공고 상세·미리보기·인증 여부·문항 메타데이터
  읽기 API만 사용한다. 인증 응답의 개인정보와 작성 답변 value는 브라우저 안에서 제외한다.
- `POST /api/v1/application-form-workspaces/{id}/local-questions/requests/{requestId}/result`: 결과 제출.
- `GET /api/v1/application-form-workspaces/{id}`: 저장한 observation 조회.

요청 ID는 인증 토큰이 아니다. 결과 제출도 회원 인증/CSRF가 필요하다.
서버 target은 source posting/position과 실제 지원 URL의 해시이며 공식 recSectorId는 별도 저장한다.
현재 API 응답의 그룹 공고는 여러 position을 포함할 수 있으므로 선택한 position의 URL을 사용한다.

## 결과

기존 `lg-question-preview.v1`은 계속 저장·조회한다. 현재 실행기는 `lg-question-collection.v2`를 반환한다.
공통 필드는 requestId, noticeId, applicationUrl, observedAt, durationMs, sectors 배열이다.
v1 coverage=`official_sector_previews_only`, v2 coverage=`sector_previews_and_available_form_metadata`.
각 sector는 id, organization, job, location, status, reason, previewText, previewSha256,
questions(`order,text,start,end`)다. SHA-256은 원문 UTF-8 기준, start/end는 Unicode code point 기준이다.

| 상태 | 의미 |
| --- | --- |
| observed | 번호를 검증해 분리한 분야별 문항 |
| unparsed | 미리보기 있음, 문항 경계가 불명확해 원문 그대로 보존 |
| unavailable | INF_NODATA 또는 빈 미리보기. 문항 없음의 증거가 아님 |
| needs_auth | 로그인 미완료/만료 |
| failed | 요청/대상/형식 확인 실패 |

중앙이 추가한 `private-lg-question-observation.v1`은 ownerId/applicationId/positionRef와 collection,
검수·범위·없음·작성/제출 false, 미확인 이유를 가진다. raw cookie/개인 답변/임의 필드는 거부한다.
번호·본문 근거/해시 검증은 의미적 정확성이나 모든 분기 확인을 보증하지 않는다.

### v2 인증 문항 메타데이터

추가 `formMetadata`는 authentication(authenticated/anonymous/unavailable), status, reason,
lengthPolicy=`lg-textarea-utf16-lf.v1`, sourceText, sourceSha256, questions를 가진다.
questions 항목은 noticeId/sectorId(문자열), sequence(정수), title/text/guide(문자열),
minLength/maxLength(정수 또는 null), required(항상 null)이다. 반환되지 않은 분야에 복제하지 않는다.
sourceText는 위 허용 필드만 투영한 questions JSON이고 sourceSha256은 그 UTF-8 해시다.
원본 개인 답변 응답의 해시가 아니다. 중앙은 JSON 중복 키·추가 개인정보 필드·잘못된 직무를 거부한다.

| 상태 | 의미 |
| --- | --- |
| observed | 실제 로그인 성공 확인 후 반환된 명시적 분야의 문항/분량 |
| needs_auth | 아직 로그인하지 않음. 공개 미리보기는 그대로 이용 가능 |
| unavailable | 인증했지만 빈 양식/INF_NODATA. 문항 없음의 증거 아님 |
| failed | 인증 확인/요청 실패 또는 공고·분야·문항·분량 검증 실패 |

분량은 LG 입력기 기준으로 공백 포함, CRLF를 LF로 바꾼 UTF-16 길이다. 일부 이모지는 2로 센다.
필수 여부·개인 조건·다음 단계는 계속 미확인이다. 분량이 있는 직무에도 coverageVerified를 부여하지 않는다.

LG 공식 양식에서 직무를 저장하면 같은 공고의 인증 문항 응답 직무가 바뀔 수 있다. 따라서 다시
확인할 때 인증 응답을 새로 읽으며 이전 직무의 분량을 복사하지 않는다. 중앙에는 각 관찰을 보존하고
웹은 현재 관찰을 표시한다. 공식 양식 저장 전에는 기본 분야로 응답될 수 있으므로, 응답의 sectorId를
사용자가 선택한 직무임을 증명하는 정보로 승격하지 않는다. 현재 수집기는 동의/선택/저장을 수행하지 않는다.

## 오류·복구

- 같은 요청과 같은 결과 재전송: 중복 INSERT 없이 성공. 다른 결과: 409 `LOCAL_QUESTION_RESULT_CONFLICT`.
- 만료: 409 `LOCAL_QUESTION_REQUEST_EXPIRED`, 다른 revision: `FORM_WORKSPACE_CHANGED`.
- 공고 지원 URL/직무 변경: 409 `SOURCE_POSITION_CHANGED`. 공고에서 다시 시작한다.
- 잘못된 필드·위치·해시·대상: 422 `LG_QUESTION_RESULT_INVALID`.
- 창을 닫거나 통신이 실패하면 새 요청으로 다시 확인한다. 자동 무한 재시도/오프라인 큐는 없다.
- 자동 수집은 직무 분야별 미리보기와 현재 인증 상태에서 반환된 문항 메타데이터까지다.
  개인 조건/후속 단계에서 달라지는 문항은 미확인으로 남긴다.

## 검증

`RUNNER_BROWSER_TEST=1 npm test`: 로그인 후 자동 재개·분야 분기·소유자 변경 차단 포함.
API `LocalQuestionIntegrationTest`: 소유권/CSRF, 저장·재조회·멱등성, 요청 만료·경합,
변경 원문·잘못된 근거·예상하지 못한 개인정보 필드 거부.
실제 LG 표본·개발 배포 검증은 EXP-0029에 구분해 기록한다.

2026-10-27 실측: 새 LG 익명 context에서도 공고 1001393 미리보기를 읽을 수 있었다.
따라서 항상 로그인을 요구하지 않고 먼저 조회하며 NO_SESSION_DATA일 때만 로그인 화면을 연다.
분야별 조회→중앙 저장→일반 웹 재조회는 MR !94/Jenkins develop #59에서 실검증했다.
검증 상세·한계는 EXP-0029에 기록했다.
