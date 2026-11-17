# 전체 웹 Windows 시험 빌드

S15P31B103-219. 현재 `apps/web` 정적 화면을 실행 파일 안에 포함하는 방식 1의 비교용 빌드다.
기존 PC 연결 앱의 진입점·세션·브라우저·배포 설정은 바꾸지 않는다. ADR-0054를 대체하는 출시 결정이 아니다.

## 빌드

Windows x64, Node.js 24 기준. 저장소 루트에서 실행한다.

```powershell
npm --prefix apps/web ci
npm --prefix apps/desktop ci
node apps/desktop/node_modules/electron/install.js
node --test apps/desktop/web-preview/static-files.test.mjs
node apps/desktop/web-preview/build.mjs
node apps/desktop/web-preview/smoke.mjs
```

결과는 `apps/desktop/release/web-preview/Jobis-Web-Preview-<버전>-<소스 SHA>-x64.exe`다.
`build-info.json`과 `.sha256` 파일에 소스·버전·해시를 기록한다. 사용자 PC에는 Node나 별도 서버 설치가 필요 없다.

기존 시험본을 보존하면서 새 실행본을 확인하려면 `--output-dir=<별도 경로>`를 함께 전달한다.
지정한 경로가 비어 있지 않으면 빌드를 중단하므로 매번 새 경로를 사용한다.
예: `node apps/desktop/web-preview/build.mjs --unpacked-only --output-dir=test-runs/desktop-package-check`.
이 선택은 로컬 출력 위치만 바꾸며 서버 게시나 기존 설치본 갱신을 수행하지 않는다.

## 실행과 범위

격리된 시험 프로필을 사람이 직접 확인할 때는 `--jobis-local-preview`를 함께 전달한다.
창이 첫 실행부터 표시되며, 같은 프로필의 로그인·PC 연결 정보를 이어서 사용한다.
프로필은 임시 폴더 아래 `jobis-native-174-`가 포함된 경로만 허용한다.

```powershell
& ".\Jobis Web Preview.exe" --jobis-local-preview "--jobis-test-user-data=$env:TEMP\jobis-native-174-local-preview"
```

이 선택은 API 출처·인증·연결 승인·자동화 권한을 바꾸지 않는다. 인터넷 연결과 개발 API의
정상 응답이 필요하다. `--jobis-web-smoke`와 Google OAuth 단독 점검은 계속 숨김으로 시작한다.

Google OAuth의 시스템 브라우저 인증과 PC 앱 복귀만 배포 전에 확인하려면 빌드한 exe에
`--jobis-google-oauth-check`를 전달한다.

```powershell
& ".\Jobis Web Preview.exe" --jobis-google-oauth-check
```

이 점검 모드는 별도 앱 데이터 폴더를 사용하고 웹 화면·자동화 실행기·Jobis API 로그인을
시작하지 않는다. 성공 창은 시스템 브라우저 인증, 임의 loopback 콜백, state·PKCE·nonce·audience
검증이 끝나 앱으로 복귀했다는 뜻이다. Google 토큰은 표시하거나 저장하지 않는다. 따라서 이 결과는
Google OAuth의 데스크톱 복귀만 증명하며 Jobis 서버 세션 생성이나 실제 서비스 로그인을 증명하지 않는다.

- 웹의 HTML·JS·CSS·이미지는 `app.asar`에 포함한다. 개발 API는 인터넷 연결이 필요하다.
- Windows Next.js export의 중첩 RSC 파일에는 패키징 복사본에서만 평탄한 요청 경로 별칭을 추가한다. 실제 웹 `out`은 수정하지 않는다.
- Electron 전용 세션 안에서 개발 웹 출처의 정적 요청만 패키지로 처리하고, `/api/`와 외부 요청은 정상 TLS로 전송한다. 파일 경로 이탈·렌더러 Node 접근·임의 프로토콜을 차단한다.
- 기존 브라우저/PC 연결 앱의 로그인은 복사하지 않는다. 로컬 앱 데이터는 별도 사용자 폴더에 보관한다.
- 외부 링크는 기본 브라우저에서 열린다. Google 로그인은 [ADR-0168](../../../docs/adr/0168-desktop-google-oauth-system-browser.md)·[ADR-0169](../../../docs/adr/0169-desktop-oauth-code-exchange-credential.md)에 따라 별도 데스크톱 client, 시스템 브라우저, 임의 loopback 포트와 PKCE를 사용하고 Google이 발급한 코드 교환 값을 함께 보낸다. 실제 Google 계정 검증 절차는 [설정 안내](../../../docs/cicd/desktop-google-oauth.md)를 따른다.
- 기존 PcAgent와 범용 자동지원 실행기를 같은 앱에 포함한다. `/pc-connect/`와 `/auto-apply/`에서 이 앱을 본인 계정에 연결·해제한다. LG 문항 조회와 함께, `/auto-apply/`에서 선택한 저장 이력·답변·파일의 범위를 승인하면 입력·첨부·임시저장 및 별도 읽기 재조회를 실행한다. 기존 전송 기록 복구는 지원되는 프로토콜과 원래 영수증 검증을 통과할 때만 가능하다. 기능 포함은 모든 사이트의 입력 정확도나 전체 완료를 보장하지 않으며, 실제 완료 범위는 작업 영수증·저장·재조회 결과로 구분한다. 최종 제출·코드 서명·사용자 PC 자동 설치는 포함하지 않는다.
- 앱에는 브라우저와 PC 실행기가 포함되며 모델 가중치는 포함하지 않는다. 자동지원에는 현재 로그인 계정에 연결된 PC, 중앙 API의 양식 작업·범위 승인 기능 활성화, AI 서버의 행동 제안·자료 매칭·반복 이력 배정 모델 연결이 필요하다. 중앙 또는 모델이 준비되지 않으면 앱 설치만으로 입력을 시작할 수 없다. `build-info.json`의 `automationCapabilities`는 포함된 실행 계약을 기록하며 서버 가용성·자료 권한·실제 완료를 대신하지 않는다.
- 220부터 격리된 preload가 읽기 전용 `window.jobisDesktop`을 제공한다. Google 로그인 시작·취소 IPC는 Jobis 최상위 프레임과 고정 origin만 호출할 수 있고, ID 토큰 외의 Google 토큰은 렌더러에 전달하지 않는다. 221부터 `/auto-apply/`는 앱 버전을 서버와 비교하고 일반 브라우저에는 다운로드 버튼을 표시한다. 앱 표식과 버전 값은 인증·인가·자동화 준비 여부의 근거가 아니다.
- 다람쥐 창([ADR-0159](../../../docs/adr/0159-desktop-app-frame-and-companion.md))은 전체·작게·숨김 세 가지로 보인다. 표시 방식과 끌어 옮긴 자리는 앱 데이터 폴더의 `pet-window.json`에 저장해 앱을 다시 켜도 이어진다. 다람쥐 창의 접기 단추, `/account/`의 다람쥐 설정, 알림 영역 메뉴가 같은 상태를 바꾼다. `window.jobisDesktop.pet` IPC는 본 창과 다람쥐 창의 고정 origin만 호출할 수 있다. 말풍선·자동 펴기 설정은 화면 쪽 `localStorage`에 둔다. `node --test apps/desktop/web-preview/pet-window.test.mjs apps/desktop/web-preview/pet-ipc.test.mjs`로 자리 계산·저장·호출 권한을 검사한다.
- portable 시험 앱이므로 설치 없이 실행하며, 서명되지 않은 파일에 Windows 경고가 나타날 수 있다.
- Playwright와 맞는 Windows Chromium을 `resources/automation-browser`에 포함한다. `JOBIS_DESKTOP_BROWSER_DIR`로 이미 준비된 브라우저를 빌드에 재사용할 수 있다. 지정한 폴더에 맞는 revision이 없으면 실패한다. 기본 경로가 비어 있으면 공식 Playwright CLI로 빌드 시 준비한다. 사용자 실행 중에는 다운로드하지 않는다.
- 기존 별도 연결 앱의 세션을 복사하지 않는다. 새 앱의 보호 저장소를 쓰며, 현재 Jobis 로그인 회원과 연결 회원이 다르거나 로그인 확인이 실패하면 작업을 받지 않는다. 앱을 종료하면 실행기를 중단한다.
- 공고의 자동 지원 시작과 자동 입력의 기본 PC는 현재 실행한 앱의 본인 연결을 우선하고 `이 PC`로 표시한다. 본인 기기 목록과 일치하는 연결만 사용하며, 직접 고른 다른 PC와 이미 만든 작업·응답을 기다리는 요청의 기기는 유지한다. 웹·구버전 앱은 기존 온라인 한 대 기본 선택을 유지한다.
- 현재 앱 연결 조회는 로그인한 소유자의 기기 ID·회원 ID만 반환한다. 고정 출처의 허용된 최상위 화면에서만 호출할 수 있으며, 다른 기기나 연결 자격·쿠키를 반환하지 않는다. 현재 앱의 연결이 없거나 확인에 실패하면 다른 PC를 자동 선택하지 않는다.
- `node build.mjs --unpacked-only`는 압축 전 패키지 실행 검증용이다. exe/latest JSON 공개 게시를 하지 않는다. 기본 빌드는 portable exe를 만든다. `node automation-smoke.mjs --live`는 새 합성 계정으로 실제 개발 API 연결·재시작·로그아웃·해제를 확인하고 그 계정을 정리한다. 채용 사이트 입력·실제 사용자 자료는 사용하지 않는다.
- `Alt`로 메뉴를 표시하고 `Ctrl+R`로 새로고침한다. 창을 닫으면 앱을 종료한다.

검증 근거: [EXP-0047](../../../docs/records/experiments/0047-web-desktop-package.md).

`smoke.mjs`는 `win-unpacked`의 앱 본체를 새 비인증 세션으로 열어 검사한 뒤 닫는다. 기존 로그인·개인 데이터는 사용하지 않는다. NSIS portable 래퍼는 Playwright 연결 시간 초과가 발생하므로, 단일 배포 exe는 별도로 실행해 실제 Windows 창을 확인한다.

## 개발 서버 다운로드 (S15P31B103-220)

웹 버튼은 개발 서버의 `/downloads/Jobis-Web-Preview-x64.exe`를 가리킨다. 정적 웹·앱 빌드에 exe를 다시 포함하지 않고 호스트 Nginx가 한 파일만 제공한다. 개발 API에 연결되는 시험 버전이므로 운영용 앱 배포를 뜻하지 않는다.

1. 변경한 앱을 빌드하고 `smoke.mjs`로 검사한다. 일반 웹 분기는 `node apps/desktop/web-preview/browser-smoke.mjs apps/desktop/.web-preview/<빌드번호>/web`으로 확인한다.
2. 버전이 포함된 exe, 빌드가 생성한 `latest.json`, `infra/deploy/publish-web-preview.sh`를 서버의 임시 업로드 폴더로 복사한다. `sudo bash publish-web-preview.sh <exe> <sha256> <latest.json>`를 실행한다. 기존 버전은 보존하며 exe와 JSON을 담은 `current` 디렉터리 링크가 원자적으로 바뀐다.
3. `infra/jenkins/nginx-https.conf`의 개발 서비스 전용 다운로드 location을 기존 서버 설정과 비교해 반영한다. 변경 전 설정을 보존하고 `sudo nginx -t` 성공 후 reload한다. 운영 서비스 설정은 바꾸지 않는다.
4. 웹 변경을 develop MR로 반영하고 개발 배포를 확인한다. `node apps/desktop/web-preview/browser-smoke.mjs --live`는 실제 웹 버튼을 눌러 받은 파일의 크기·SHA256을 로컬 빌드 기록과 비교한다.
5. 파일만 복구할 때는 보존된 이전 exe를 같은 게시 스크립트에 해당 해시·JSON과 함께 전달한다. 웹 롤백과 파일 버전 복구는 별개다. 같은 버전 번호의 다른 내용은 게시를 거부하므로 새 앱에는 반드시 새 버전을 부여한다.

다운로드 응답은 `application/octet-stream`, `Content-Disposition: attachment`, `Cache-Control: no-store`다. 공개 디렉터리 목록·비밀 파일은 제공하지 않는다. 기존 219 앱은 표식이 없으므로 종료하고 220 이상 파일을 실행해야 새 표시를 볼 수 있다. 후속 검증: [EXP-0048](../../../docs/records/experiments/0048-desktop-download.md).

## 최신 버전 확인 (S15P31B103-221)

- `GET /downloads/web-preview/latest.json`: `schemaVersion: 1`, `channel: preview`, `platform: win32`, `arch: x64`, `version`, `downloadUrl`, `bytes`, `sha256`. 캐시 없이 조회한다. URL은 같은 개발 origin의 버전 고정 exe로 제한한다.
- 버전 파일 URL: `/downloads/web-preview/Jobis-Web-Preview-<version>-<source SHA 8자리>-x64.exe`. `/var/www/jobis-downloads/web-preview/releases/<파일명>/app.exe`로 제공하며 기존 파일을 덮어쓰지 않는다. 일반 웹의 고정 다운로드 URL과 latest JSON은 `current` 링크의 같은 배포를 가리킨다.
- 페이지 진입 시 내장 버전과 SemVer 순서로 비교한다. 같으면 `최신 버전입니다`, 낮으면 `최신 버전이 아닙니다`와 다운로드 링크를 표시한다. 서버보다 앞선 시험 버전은 별도로 표시하며 다운그레이드를 유도하지 않는다.
- 조회 실패·8초 초과·잘못된 metadata는 `버전을 확인할 수 없습니다`와 `다시 확인`으로 처리한다. 시험 버전의 숫자 식별자도 숫자로 비교하며 build metadata는 순서에 반영하지 않는다.
- 다운로드 버튼은 기본 브라우저로 검증된 URL을 연다. 내려받은 파일을 사용자가 실행하며 현재 파일을 자동 교체하거나 종료하지 않는다. 220 이하 앱에는 이 확인 화면이 없으므로 221 버전을 한 번 직접 내려받아야 한다.
- `node --test apps/desktop/web-preview/desktop-release.test.mjs`, `node apps/desktop/web-preview/version-smoke.mjs`로 비교/응답 경계와 실제 패키지의 모의 응답 회귀를 검사한다. 서버 게시 후 `smoke.mjs`로 실제 최신 상태를 검사한다. [EXP-0049](../../../docs/records/experiments/0049-desktop-version.md).
- `node apps/desktop/web-preview/version-download-smoke.mjs --live`는 배포 웹에 구버전 표식만 모의하고 실제 서버의 JSON·다운로드 버튼·전체 파일 SHA256을 확인한다. 220 앱 자체에 새 코드가 들어 있다는 의미는 아니다.

## MR 병합 자동 배포 (S15P31B103-223)

develop의 새 SHA마다 CI가 다음 preview 번호를 예약하고 Windows exe·앱 내장 버전·파일 속성·latest JSON에 반영한다. 같은 SHA 재실행은 같은 파일을 재사용한다. 웹 배포가 확인된 뒤에만 최신 파일을 게시하며 운영/master는 대상이 아니다. [서버 준비·실패 복구·검증 절차](../../../docs/cicd/desktop-preview.md)를 따른다.

배포 준비 폴더에는 웹 셸뿐 아니라 같은 SHA의 `apps/desktop/src`와 `services/runner/src`도 포함한다. `automation-bundle.test.mjs`는 그 격리된 폴더에서 실제 main/preload를 묶어 IPC·PcAgent·범용 실행기·공용 네트워크 보안 코드의 의존성이 빠지지 않았는지 검사한다. 이 CPU 검사는 설치 파일 실행이나 실제 사이트 검증을 대신하지 않는다.

로컬 `node build.mjs`는 수동 시험용이며 기본 버전을 공개 게시하지 않는다. CI 빌드는 같은 SHA의 dev 정적 이미지를 사용하고, 버전 문자열은 컴파일 시 고정한다. `googleClientConfigured: null`은 dev 웹 이미지의 설정을 재사용했다는 의미이며 실제 Google 로그인 검증을 뜻하지 않는다.
