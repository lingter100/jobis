# EXP-0048: 웹 앱 구분과 Windows 다운로드 검증

- **날짜:** 2026-10-28
- **영역:** desktop
- **상태:** 진행 중
- **관련 이슈:** S15P31B103-220 (219 시험 패키징 후속)

## 목적

`/auto-apply/`의 웹 다운로드와 앱 상태 표시를 확인한다. 자동 입력·제출의 실행 성공은 이 검증에 포함하지 않는다.

## 가설

격리된 preload가 제공하는 읽기 전용 표식을 hydration 후 읽으면 동일한 정적 화면에서도 브라우저와 패키지 실행을 구분할 수 있다. 서버가 고정 다운로드 경로로 검증된 exe를 제공하면 웹 버튼 클릭으로 같은 파일을 받을 수 있다.

## 방법

변경 전 소스와 개발 HTTPS 응답을 기록한다. 변경 후 같은 `/auto-apply/` 경로를 일반 Chromium과 실제 Electron 패키지에서 읽는다. 웹 링크·앱 문구·다운로드 링크 부재·페이지 오류·새로고침을 검사한다. 서버 공개 전 파일 SHA256을 고정하고 업로드 및 HTTP 다운로드의 크기·SHA256을 비교한다. API/DB와 실제 지원서 제출은 수정하지 않는다.

## 환경

Windows x64, Node 24.19.0, Electron 45.0.0, Next.js 16.4.2, Playwright 1.64.1. 기준 커밋 `3690b9b`, 개발 서버 기준 `d3fa8ef`. 입력은 저장소 정적 화면과 비인증 세션이며 무작위 표본·시드는 없다.

## 실행 절차

계획 기록 후 기준 응답 확인 → 코드 변경 → 웹 정적 검사/빌드 → Windows exe 빌드 → 브라우저/Electron 회귀 → 서버 다운로드 검증. 명령·실제 결과는 아래에 추가한다.

## 결과

기준 소스에는 preload가 없고 다운로드 링크가 `/coming-soon`을 가리킨다.

## 해석

앱 표식은 실제 preload에서 공급되며 웹에서는 존재하지 않았다. 정적 export의 첫 hydration과 새로고침에서도 올바른 분기가 유지됐다.

## 한계

앱 표식은 화면 분기용이며 인증·인가 또는 자동화 실행 가능 여부의 근거로 사용하지 않는다. 코드 서명·자동 업데이트·자동 제출은 별도 범위다.

## 결론

로컬 웹·앱 분기 및 서버 실행 파일 다운로드 검증 완료. 개발 웹 배포와 버튼 클릭 검증은 후속 기록한다.

### 실행 결과 (2026-10-28)

- 변경 전: 다운로드 경로 404, 개발 웹 revision `d3fa8efb5a4adab2849d4f47e7333a9041cc7ce6`.
- `npm --prefix apps/web run lint`: 통과. Next 빌드·TypeScript 검사와 정적 페이지 29개 생성 통과.
- `node --test apps/desktop/web-preview/static-files.test.mjs`: 3/3 통과.
- `node apps/desktop/web-preview/build.mjs`: Windows portable exe 생성, 146,477ms. 소스 `3bf3f8c5c04ed9fbae8b35ab258fec9dc5f7d8a1`.
- 결과: `Jobis-Web-Preview-0.1.0-preview.220-3bf3f8c5-x64.exe`, 114,112,177바이트, SHA256 `140ed00d29906a457a66d39628fa12d974677ad0467c8f464f2a4aa126b48bfa`.
- `node apps/desktop/web-preview/browser-smoke.mjs apps/desktop/.web-preview/1793163395084/web`: 실제 Chrome에서 웹 다운로드 링크·앱 표식 부재·새로고침 통과. 1440×960 및 390×844 화면 확인. 로컬 정적 파일을 요청에 연결한 검사이며 배포 웹 검사와 구분한다.
- `node apps/desktop/web-preview/smoke.mjs`: 실제 패키지 5개 화면 200, 앱 표식·버전·읽기 전용 객체 확인, `/auto-apply/` 지정 문구·다운로드 링크 부재·새로고침 통과. 공고 API 200(7,127건), 비인증 me 401, csrf 200. 페이지 오류·취소 이외의 네트워크 실패·실패 자산 모두 0.
- app.asar 목록 525개, preload 포함. `.env`, node_modules, state, credentials 경로 없음.
- 서버 게시의 잘못된 해시 입력은 `파일 해시 불일치`로 종료(코드 1). 정상 게시 뒤 HTTP 다운로드 SHA256은 원본과 일치.
- 다운로드 HEAD 200, `Content-Length: 114112177`, `application/octet-stream`, attachment, no-store, nosniff 확인. Range 206/2바이트, POST 403, 디렉터리 404.
- 웹 변경은 develop MR로 반영한다. 이 기록 작성 시 웹 배포 전이며 실제 웹 버튼 클릭 검증·배포 SHA는 Jira/MR에 후속 기록한다. GitLab 현재 계정 seongdh1001의 프로젝트 access_level 40(Maintainer)을 확인했다. 사용자 요청의 개발 웹 반영에 적용하며 운영 배포는 포함하지 않는다.

### 실패와 수정

1. 별도 Nginx 문법 검사에 worker 사용자를 누락해 프록시 temp 소유권이 변경됐다. 큰 API 응답 수신 실패를 재현하고 원래 설정으로 권한을 복구했다. TS-0016에 잘못된 가설·원인·복구·재발 방지 기록.
2. 최초 공개 파일 위치 `/var/lib/jobis/...`는 상위 디렉터리 750으로 Nginx가 접근하지 못해 403이었다. 비공개 영역 권한을 완화하지 않고 `/var/www/jobis-downloads/web-preview`로 공개 파일만 옮겼다. 수정 커밋 `7816554`, 이후 다운로드 200과 전체 해시 일치.
3. 서버 Nginx 원본과 저장소에는 운영 location의 기존 차이가 있었다. 기존 설정 전체를 덮어쓰지 않고 개발 블록에 다운로드 location 9줄만 추가한 별도 복사본을 diff 검토·백업·검사 후 적용했다. 원본 백업은 서버의 이번 작업 임시 디렉터리에 보존했다.

### 원본 결과 위치

로컬 무시 경로 `apps/desktop/release/web-preview/`의 `build-info.json`, `smoke-result.json`, `browser-local-result.json`, `browser-local*.png`, `auto-apply.png`, `download-check.exe`. 실제 웹 배포 검사는 같은 위치의 `browser-live-result.json`으로 생성한다. 실행 파일과 원본 출력은 Git에 넣지 않는다.
