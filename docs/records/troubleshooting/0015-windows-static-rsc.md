# TS-0015: Windows 정적 웹의 RSC 경로와 앱 패키지 검증

- **상태:** 해결
- **날짜:** 2026-10-28
- **영역:** desktop
- **관련:** S15P31B103-219, [EXP-0047](../experiments/0047-web-desktop-package.md), [해결 커밋 7b653c7](https://lab.ssafy.com/s15-final/S15P31B103/-/commit/7b653c790ce79baaf4c6c1ac7d2b23ace55a3cd3)

## 증상

Windows 정적 웹을 Electron에 넣으면 주요 화면은 열리지만 링크 미리 읽기에서 `/jobs/__next.!KHNpdGUp.jobs.__PAGE__.txt` 등 17개 고유 경로가 404였다. 같은 화면·이동 순서 시험에서 정적 실패 응답은 총 106개, JS 예외는 0개였다.

별도 시험 도구 오류도 있었다. 최초 `page.goto: net::ERR_ABORTED; maybe frame was detached?`는 앱 초기 로드와 시험 탐색의 경합이었다. 숨긴 창의 `page.screenshot: Timeout 30000ms exceeded.`는 창을 표시한 후 없어졌다. 실제 로그인/사용자 데이터와 관계없는 격리 시험에서 발생했다.

NSIS portable exe를 Playwright `_electron.launch`에 직접 넘기면 `TimeoutError: Timeout 60000ms exceeded.`였다. 같은 파일을 정상 실행하자 임시 폴더로 압축 해제된 앱 창과 공고 목록이 확인됐다. 자동 시험은 `win-unpacked` 본체로, portable 래퍼의 실행 확인은 Windows UI로 구분했다.

## 환경

Windows x64, Node 24.19.0, Next.js 16.4.2, Electron 45.0.0, electron-builder 26.18.0. 웹 기준 커밋 d3fa8ef. 원본 결과는 Git 제외 `apps/desktop/release/web-preview/smoke-before-rsc-fix.json`에 있다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 패키징 중 RSC 파일이 누락됐다 | 실제 web/out, staging, app.asar 파일 목록 비교 | 틀림. 원본 내용은 모두 있었으나 디렉터리 형태가 달랐다 |
| 2 | Windows export 경로 변환이 브라우저 요청 이름과 다르다 | Next export/index.js와 segment-value-encoding.js 확인 | 맞음. path.relative의 역슬래시는 슬래시만 점으로 바꾸는 변환에 남았다 |
| 3 | 동일 원문의 평탄한 별칭으로 해결할 수 있다 | 패키지 복사본에 별칭 추가 후 같은 5개 화면·내부 이동·리로드 시험 | 맞음. 정적 실패 응답 0개, JS 예외 0개 |

## 근본 원인

Next 16.4.2의 `collectSegmentPathsImpl`은 플랫폼 `path.relative`를 사용하고 `convertSegmentPathToStaticExportFilename`은 `/`만 `.`으로 바꾼다. Windows에서는 실제 파일이 `jobs/__next.!KHNpdGUp/jobs/__PAGE__.txt`로 남지만 클라이언트는 점으로 연결한 파일명을 요청했다. 애플리케이션 양식·API·인증 장애가 아니었다.

## 해결

`web-preview/normalize-export.mjs`가 패키지 복사본의 중첩 `__next.*` 파일에 평탄한 별칭을 만든다. 원본 `apps/web/out`·웹 소스·Next 의존성은 수정하지 않는다. 기존 대상과 내용이 다르면 `RSC_ALIAS_CONFLICT`로 빌드를 중단한다. 시험 도구는 최초 로드 완료를 기다리고 캡처 시 실제 창을 표시한다.

초기 패키징 설정에서도 숫자 enum 대신 문자열 아키텍처를 넘겨 `arch=1`이 출력되고 원래 PC 연결 앱 설정이 상속됐다. `Arch.x64`와 별도 projectDir로 고쳐 `arch=x64` 및 독립 파일 구성을 확인했다. 초기 산출물은 전달 대상에서 제외했다.

## 재발 방지

별칭 생성·재실행·내용 충돌 단위 시험과 실제 Electron의 정적 실패 응답 0개 조건을 추가했다. 단순 첫 화면 성공을 내부 탐색 성공으로 보지 않는다. 동일 파일에 대한 패키징 실행을 겹치지 않는다.

## 배운 점

정적 export도 운영체제별 파일 경로 차이를 검증해야 한다. 브라우저가 전체 탐색으로 복구하면 겉으로는 정상처럼 보일 수 있어, 클라이언트 이동 유지와 네트워크 실패를 함께 검사한다.
