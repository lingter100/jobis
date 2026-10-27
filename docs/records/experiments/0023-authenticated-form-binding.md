# EXP-0023: 인증 분기 양식 관찰과 소유권 연결 검증

- **상태:** 진행 중 (서버 배포·LG 미리보기 읽기 확인, PC 연결 앱 실연결 대기)
- **날짜:** 2026-10-26
- **영역:** ai / api / runner
- **관련:** S15P31B103-172, ADR-0053

## 1. 목적·질문
인증 폼을 해당 회원·직무·현재 분기에만 저장하며, 미확인 범위를 보존하는가?

## 2. 가설
최소 DOM 자료와 중앙 연결 정보를 별도 검증하면 쿠키/답변 없이 문항을 저장할 수 있다.
회원·세션·revision 변경 시 이전 화면 결과는 저장하지 않아야 한다.

## 3. 방법
최초 실행 전 develop 68d9ca5를 기준으로 계획을 작성했다. 제공자 부재 확인 후 사용자가 중앙·runner 구현을 승인하여 범위를 확장했다.
동료 EXP-0020/0021/0022 병합으로 우리 기록은 0023으로 이동했다.
- 기준선: 공개 Greenhouse 자동 확인만 존재. 개인 세션/저장 endpoint·runner 없음.
- 변경: 개인 브라우저·중앙 참조/관찰 저장·현재 화면 검증·웹 연결.
- 고정: 모델/collector/기존 회원 데이터/공개 자동 작업 유지.
- 지표: 소유/작업/세션/직무/분기/시각 불일치 거부, 인용 정확성, 비밀/답변 제외, 저장 재조회.
- 자료: 직접 만든 한국어 합성 로그인/조건부 폼. 실제 LG 검증과 구분.

## 4. 환경
Windows Node 24.18.0, Python 가상환경, Playwright 1.64.1/Chromium.
서버 Docker Java 21/Spring Boot 4.1.1/H2, Node 24, 비루트 Chromium sandbox.
시험 초기화는 H2에만 적용하며 기존 개발 MySQL 데이터를 초기화하지 않는다.

## 5. 실행 절차
- AI: python -m pytest tests/ai/test_session_form_router.py tests/ai/test_session_form.py tests/ai/test_form_binding_client.py tests/ai/test_session_form_service.py -q
- DOM: FORM_DOM_BROWSER_TEST=1 python -m pytest tests/ai/test_form_dom_reader.py -q
- runner: npm run check, RUNNER_BROWSER_TEST=1 npm test
- API: Dockerfile test target, Maven clean verify
- web: 관련 ESLint·tsc --noEmit, Dockerfile build target에서 전체 lint/Next 정적 빌드.
- infra: bash infra/deploy/test-deploy.sh, 격리 runner health

## 6. 결과

| 검증 | 관측 결과 |
| --- | --- |
| AI 소비·HTTP 인증/크기/소유권 | 48 passed, 0.40s |
| DOM 로그인/조건부/비밀 제외 최종 | 3 passed, 11.74s |
| runner 고유 회귀 | 5 passed, 1.02s (실제 Chromium 합성 화면 포함) |
| API 전체 | 76 tests, failures 0, errors 0; 172 통합 6개 포함 |
| AI 전체 Docker 회귀 | 712 passed, 8 skipped, 1 warning in 20.07s |
| runner Docker runtime 회귀 | 5 passed, 0 skipped; 2.59s |
| 웹 | 전체 ESLint·TypeScript·26개 정적 경로 빌드 통과 |
| 모의 배포 | runner 이미지 고정·개발 overlay·롤백·백업 검증 통과 |
| 서버 runtime | uid 10002, read-only rootfs, Chromium sandbox·seccomp에서 healthy |
| 서버 runner의 실제 LG 로그인 | 미완료. 공개 페이지 접속·렌더링만 확인 |
| 개발 배포 | f32b01e, Jenkins #51 SUCCESS, 웹/API/AI/runner healthy, HTTP release 일치 |
| 개발 MySQL | V7 성공, 양식 참조·회원 작업·비공개 관찰 테이블 3개 생성 |
| 배포 화면 회귀 | 공개 LG 원격 렌더링·암호화 스크롤 명령·재접속 뒤 연결 삭제 통과 |
| 실제 권한 거부 | 직무 확인 없는 capture 422, 다른 시험 회원의 작업 GET 404 |

시간은 단일 시험 실행 출력이며 서비스 속도/전체 사이트 품질 수치가 아니다.
첫 API 실행의 오류 2개는 Mockito 응답 재설정에서 발생했다. doAnswer/doReturn으로 시험 설정을 고친 뒤 76개 전체 통과.
Windows 제한 실행에서 rename EPERM/Git hook NtCreateDirectoryObject 오류가 발생해 환경 권한으로 동일 검사/훅을 수행했다.
LG 조회 주소는 공개 코드의 상대 경로 앞에 /rmk가 붙었다. 최초 runner의 조회 차단/빈 목록을 확인하고 실제 요청 경로로 읽기 목록을 고쳤다.
지원서 저장·동의·최종 제출 요청은 허용하지 않았다.
통합 코드 a60e61b의 API/AI/runner/web Docker 검증은 전부 통과했다. 웹 첫 검증 실패는 저장소 밖 도우미가 BUILD_SHA 인자명까지 치환한 오류였으며, 같은 소스에 올바른 인자를 전달하여 통과했다.
이후 develop 99cf813을 통합한 변경은 동료 채점 노트북/문서와 기록 번호 정리뿐이며, 위 네 서비스 빌드 입력 코드는 같았다. 실제 배포 커밋은 Jenkins에서 다시 검증한다.
Jenkins #48·#49에서 제한 checkout 파일 모드가 비루트 실행을 막았다. 이전 개발 버전으로 복원 후 소스 읽기 권한과 실제 runtime 시작 검사를 보완했다. 재현·수정 시험은 TS-0009에 보존한다. archive 검증 성공을 실제 배포 성공으로 보지 않는다.

원본: 작업 PC 저장소 밖 test-runs/172-*.json, 서버 /tmp/jobis-172-* 격리 빌드 로그.
개인 계정·쿠키·입력·개인 화면은 Git에 포함하지 않는다.

## 7. 해석
다른 회원 조회와 화면 변경 후 늦은 저장을 거부하는 경로를 검증했다.
AI 자체 리뷰·시험이며 독립 리뷰 또는 실제 채용 사이트 호환률로 보지 않는다.

## 8. 한계·위협 요인
실제 LG 로그인 후 문항 저장·중앙 MySQL 재조회는 남아 있다. 로그인 전 공개 페이지 시험은 그 증거가 아니다.
사용자의 현재 직무 확인에 의존한다. 다른 단계/분기·동의/저장 선행 단계·SNS/외부 인증은 지원을 보장하지 않는다.
label/maxlength 관찰은 의미·분량 계산 승인이 아니며 현재 결과는 partial이다.

## 9. 결론과 다음 행동
수동 원격 화면은 사용자의 문항 자동 확인 요구를 충족하지 못했다. 이후 사용자는 웹을 유지하고
사용자 PC의 연결 앱이 문항 조회·지원서 입력·임시 저장을 담당하는 방향을 확정했다.
PC 실행과 중앙 저장·재조회가 연결되기 전 Jira 전체 완료를 주장하지 않는다.

## 10. 사용자 검증 이후 확인 (2026-10-26, 사후 기록)

서버 runner와 사용자가 별도 Chrome에서 로그인한 LG 세션이 달랐다. 서버의 공고 화면을
문항 확인 화면처럼 안내했고, 사용자가 화면 탐색·저장을 직접 수행해야 하는 설계 문제를 확인했다.
중간 개발 배포 시 화면에서 HTML 응답을 JSON으로 해석하는 오류도 발생했다. 자동화 구현 완료가 아니다.

아래는 사용자 승인 후 **로컬 브라우저에서 읽기만 수행한 별도 탐색**이다.
원래 합성 시험의 사전 방법이나 서버 자동 수집 성공으로 소급하지 않는다.

| 조회 조건 | 실제 응답 | 해석 |
| --- | --- | --- |
| 공고 1002265, 인증 없이 입력 항목 정의 조회 | HTTP 200, status S | 공개 항목 목록이며 자소서 문항 확보가 아님 |
| 같은 공고, 인증 없이 문항 미리보기 조회 | HTTP 200, status E, NO_SESSION_DATA | 로그인 필요 |
| 로그인 세션, 공고 1002265·모집 분야 1 미리보기 | HTTP 200, status E, INF_NODATA | 자료 미확보. 문항 없음으로 확정하지 않음 |
| 로그인 세션, 공고 1001393·모집 분야 1 미리보기 | HTTP 200, status S, 문항 2개 | 문항 텍스트 조회 성공 |
| 로그인 세션, 공고 1002314·모집 분야 1 미리보기 | HTTP 200, status S, 문항 4개 | 문항 텍스트 조회 성공 |

LG 공개 클라이언트의 `retrieveJobNoticesDetail`에서 공고별 `recList.recSectorId`를 확인한 뒤
`retrieveIntroducesPreview`에 `jobNoticeId`, `recSectorId`를 전달했다. 미리보기의
`introducePreviewText`만 읽었으며 약관 동의·지원서 생성/입력/저장/제출은 실행하지 않았다.
글자 수·필수 여부·조건부 추가 문항은 해당 응답에서 확인되지 않았다. 표본 3개·분야 1개씩의 탐색이며
전체 LG 지원 양식 호환률·정확도·저장 성공률로 확대하지 않는다. 문항 원문·계정·쿠키는 Git에 넣지 않는다.

서비스의 position ID 끝자리와 LG 모집 분야 번호가 같다고 가정하면 안 된다.
현재 서비스의 LG position은 원래 공고 단위이고, LG 공고 하나가 여러 모집 분야를 포함할 수 있다.
대상 position의 실제 applyUrl에서 공고 번호를 확인하고 공식 모집 분야를 추가 연결해야 한다.
근거는 이 대화의 실제 조회 응답과 Jira S15P31B103-172 댓글 278319다.
