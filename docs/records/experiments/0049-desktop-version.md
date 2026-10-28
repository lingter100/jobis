# EXP-0049: 앱 버전 비교와 최신 실행 파일 다운로드 검증

- **날짜:** 2026-10-28
- **영역:** desktop
- **상태:** 완료
- **관련:** S15P31B103-221

## 목적

실행 앱의 내장 버전과 서버 최신 버전을 비교해 현재/구버전 문구 및 최신 exe 다운로드를 제공한다.

## 가설

버전 고정 파일과 검증된 JSON을 함께 원자적으로 게시하고 앱의 정적 파일 처리에서 이 요청을 서버로 전달하면, 캐시나 파일 교체 시점과 관계없이 해당 버전의 다운로드를 제공할 수 있다.

## 방법

변경 전 최신 JSON의 HTTP 상태와 소스 분기를 기록한다. 변경 후 SemVer 숫자·시험 버전 순서/잘못된 응답을 검사하고, 일반 Chrome·실제 Electron에서 최신/구버전/서버보다 앞선 버전/실패/재시도를 확인한다. 서버 응답 모의 시험과 실제 게시 서버 시험을 분리한다. 실제 exe 전체 SHA256, metadata와 다운로드 일치, 웹/앱 새로고침을 확인한다.

## 환경

Windows x64, Node 24.19.0, Electron 45.0.0, Next 16.4.2, Playwright 1.64.1. 기준 develop d9eafd7, 앱 0.1.0-preview.220. 무작위 표본/시드 없음.

## 절차와 기준값

계획 기록 후 변경/검사를 수행한다. 기준 `/downloads/web-preview/latest.json` 404, 앱 배너는 `현재 데스크톱 앱입니다`, 최신 버전 조회 기능 없음.

## 결과

| 항목 | 변경 전 | 변경 후 |
| --- | --- | --- |
| 최신 JSON | HTTP 404 | HTTP 200, application/json, no-store |
| 앱 표시 | 현재 데스크톱 앱입니다 | 최신/구버전/서버보다 앞선 버전/조회 실패 구분 |
| 다운로드 | 고정 exe만 제공 | 고정 URL과 버전 고정 URL, JSON·파일 동시 전환 |

- `npm --prefix apps/web run lint`와 변경 TS/TSX 4개 Prettier 검사 통과. Next 빌드·TypeScript·정적 페이지 29개 생성 통과.
- `node --test apps/desktop/web-preview/desktop-release.test.mjs apps/desktop/web-preview/static-files.test.mjs`: 7/7 통과. 숫자 시험 버전, 큰 정수, build metadata, 잘못된 버전·외부 URL·채널·해시·경로를 검사했다.
- `node apps/desktop/web-preview/build.mjs`: 소스 `be3cba9cc0bce47bf20f7d34214ce41433377927`, Windows x64 portable `0.1.0-preview.221`, 199,781ms. 성능 전후 비교 실험이 아니므로 이 시간에서 성능 개선을 추론하지 않는다.
- 파일 `Jobis-Web-Preview-0.1.0-preview.221-be3cba9c-x64.exe`, 114,111,814바이트, SHA256 `9c49e34e0c50ff417622048682141d71086b24be80a35ef9967bb6069f2d75e6`. 빌드 후 추가 변경은 검증 스크립트와 문서이며 실행 파일에 들어가는 소스는 같다.
- `node apps/desktop/web-preview/version-smoke.mjs`: 실제 Electron 패키지에 fetch 응답만 모의했다. 최신/구버전/앞선 버전/503/잘못된 URL/8초 초과 6개 상태, 재시도, 새로고침, 다운로드 클릭의 외부 창 URL 전달 통과. 모의 최신 버전 222를 서버에 게시하지 않았다.
- `node apps/desktop/web-preview/smoke.mjs`: 실제 게시 서버 latest 조회 200·버전 221·패키지 응답 표식 없음, 지정 최신 문구와 새로고침 통과. 패키지 5개 화면 200, 클라이언트 탐색·공고 API 200(7,128건)·비인증 me 401·csrf 200. 페이지 오류/실패 자산/취소 외 통신 실패 모두 0.
- portable exe를 직접 시작하고 로컬의 임시 CDP 포트로 확인했다. 실제 내장 표식 221, 최신 문구·웹 다운로드 버튼 부재 확인 후 창을 종료했다. `win-unpacked` 검사와 별도 수행했다.
- `node apps/desktop/web-preview/version-download-smoke.mjs apps/desktop/.web-preview/1793166364389/web`: 정적 웹에 220 앱 표식만 모의하고 실제 서버 latest 221을 조회했다. `최신 버전이 아닙니다` → `최신 버전 다운로드` 실제 클릭 → 전체 파일 114,111,814바이트·원본 SHA256 일치. 220 exe 자체에 새 화면이 있다는 의미는 아니다.
- Linux 임시 경로에서 `sudo bash infra/deploy/test-web-preview-publish.sh`: 정상 게시·잘못된 해시·JSON 버전 불일치·원자적 전환·이전 파일 보존·같은 버전 다른 파일 거부 통과. 실제 배포 경로를 바꾸지 않는 작은 MZ fixture 시험이다.
- 실제 서버의 기존 220 파일로 초기 metadata를 구성한 뒤 검증한 221 파일과 JSON을 게시했다. 고정/버전 고정 exe 모두 HEAD 200, 동일 Content-Length, attachment, nosniff. 고정 URL no-store, 버전 고정 URL immutable. Nginx 문법 검사·reload 통과. 다른 설정 블록을 유지하고 검사 전후 실제 proxy/body temp 소유권 www-data:700 확인.
- 원본 결과는 로컬 ignored `apps/desktop/release/web-preview/`의 `build-info.json`, `latest.json`, `version-smoke-result.json`, `smoke-result.json`, `portable-result.json`, `version-local-result.json`과 상태별 PNG에 있다. 재현 가능한 검사 코드는 `apps/desktop/web-preview/`와 `infra/deploy/test-web-preview-publish.sh`에 보관한다.

실패 시도: Electron custom protocol에서 Playwright `page.route`로 metadata를 대체하려던 시험은 조회 실패 문구와 응답 관측 0건으로 실패했다. 이를 제품 통신 장애로 확정하지 않고 화면 회귀는 fetch fixture로 분리했다. 이후 실제 서버 요청 200을 별도로 검증했다. portable 직접 실행의 첫 시도는 초기 탐색 중 `page.goto: net::ERR_ABORTED; maybe frame was detached?`로 실패했고, 홈의 networkidle을 기다린 뒤 이동하여 통과했다.

## 해석

정적 화면을 포함한 앱에서도 배포 경로만 네트워크로 전달하면 서버 최신 버전을 비교할 수 있다. 구버전 화면은 실제 파일을 다운로드했고, 서버의 고정 링크가 후속 버전으로 바뀌어도 이미 조회한 버전 고정 링크는 그 파일을 유지한다. JSON 오류와 통신 실패를 최신 상태로 처리하지 않았다.

## 한계

자동 설치·파일 덮어쓰기·자동 재시작은 포함하지 않는다. 기존 220 앱에는 새 화면 코드가 없으므로 이 기능을 포함하는 첫 exe를 직접 받아야 한다. unsigned portable 시험 버전이며 실제 로그인·Google OAuth·지원서 입력/제출 검증은 포함하지 않는다. 앱 표식은 권한 판정용이 아니다.

## 결론

앱 버전 비교, 실패/재시도 처리, 서버 metadata와 실제 exe 다운로드 일치 검증 완료. 이 기록은 develop 웹 배포 전의 실험 결과이며, MR 병합·Jenkins 개발 배포와 배포 웹 재검증은 S15P31B103-221/Jira 및 MR에 후속 기록한다. 배포 후 `browser-smoke.mjs --live`, `version-download-smoke.mjs --live`로 같은 파일을 재확인한다.
