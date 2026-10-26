# EXP-0023: 인증 분기 양식 관찰과 소유권 연결 검증

- **상태:** 진행 중 (합성 회귀 완료, 실제 LG 로그인·개발 배포 검증 대기)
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
| 실제 LG 로그인 | 아직 미실행. 공개 페이지 접속·렌더링만 확인 |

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
실제 LG 로그인 후 문항·중앙 MySQL 재조회와 개발 배포 확인은 남아 있다.
사용자의 현재 직무 확인에 의존한다. 다른 단계/분기·동의/저장 선행 단계·SNS/외부 인증은 지원을 보장하지 않는다.
label/maxlength 관찰은 의미·분량 계산 승인이 아니며 현재 결과는 partial이다.

## 9. 결론과 다음 행동
개발 배포 후 사용자 LG 이메일 로그인으로 검증한다. 그 전 Jira 전체 완료를 주장하지 않는다.
