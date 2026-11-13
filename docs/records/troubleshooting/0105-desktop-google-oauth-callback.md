# TS-0105: PC 앱 Google OAuth 콜백 단절

- **상태:** 해결
- **날짜:** 2026-11-13
- **영역:** desktop
- **관련:** [ADR-0168](../../adr/0168-desktop-google-oauth-system-browser.md), [ADR-0169](../../adr/0169-desktop-oauth-code-exchange-credential.md)

## 증상

Windows PC 앱의 로그인 화면에서 Google 로그인을 누르면 다음 두 화면이 나타났다.

- `accounts.google.com/v3/signin/accountchooser`: 정상 계정 선택·로그인 화면이지만 완료해도 Jobis 앱 로그인 상태에 반영되지 않음
- `accounts.google.com/gsi/select`: 내용이 없는 흰 화면

브라우저에서 같은 배포 웹을 열었을 때는 Google 로그인이 정상 동작했다. 오류 응답 대신 Google 로그인 화면이 표시되어 client ID나 Google 페이지 접근 문제처럼 보였지만, 실제 실패 지점은 로그인 완료 결과가 PC 앱으로 돌아오는 단계였다. URL의 요청별 상태값과 토큰 가능 값은 기록하지 않았다.

## 환경

- Windows 11, Electron 45, Node.js 24 대상 패키지
- `apps/web` Next.js 16 정적 export를 포함한 `Jobis Web Preview`
- 앱 표시 origin: 개발 HTTPS origin, 정적 파일은 Electron protocol handler가 제공하고 `/api/`는 원격 API 호출
- 기존 Google 인증: Google Identity Services JavaScript 팝업, 웹 애플리케이션 OAuth client ID, ID 토큰 콜백
- 확인 파일: `apps/desktop/web-preview/main.mjs`, `preload.mjs`, `GoogleSignInButton.tsx`, `GoogleJwtIdTokenVerifier.java`

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 웹 client ID나 승인된 JavaScript origin이 빠졌다 | 실제 Google URL의 `client_id`·`origin`과 빌드 설정을 확인 | 계정 선택 화면이 정상 표시되고 값도 배포 origin과 일치해 직접 원인이 아님 |
| 2 | 앱의 Google 쿠키가 없어서 로그인되지 않는다 | 시스템 브라우저와 Electron 세션 분리 여부 확인 | 세션은 분리되지만 시스템 브라우저 인증 자체는 성공함. 앱 결과 전달 단절이 더 직접적인 원인 |
| 3 | Electron이 GIS 팝업을 시스템 브라우저로 옮기면서 원래 페이지의 JavaScript callback이 사라진다 | `setWindowOpenHandler`와 `will-navigate` 구현, GIS callback 구현을 함께 추적 | 맞음. 외부 URL은 `shell.openExternal` 뒤 Electron 팝업이 `deny`되어 opener/callback 연결이 끊김 |
| 4 | Google 화면만 Electron 팝업 안에 허용하면 된다 | Google OAuth embedded user-agent 정책과 `disallowed_useragent` 조건 확인 | 동작·정책상 허용할 수 없는 해결책 |
| 5 | 데스크톱 client ID와 PKCE만으로 인가 코드를 교환할 수 있다 | 실제 Windows 앱에서 계정 인증·loopback callback 뒤 Google 토큰 응답을 안전한 오류 코드로 분류 | 틀림. 해당 desktop client는 `client_secret` 누락을 `invalid_request`로 거부했으며 `DESKTOP_GOOGLE_OAUTH_TOKEN_CLIENT_SECRET_REQUIRED`로 확인 |

## 근본 원인

웹 GIS 팝업 흐름은 Google 창이 원래 웹 페이지의 callback으로 ID 토큰을 돌려주는 것을 전제로 한다. PC 앱은 보안을 위해 모든 외부 팝업을 시스템 브라우저로 열고 Electron 창 생성을 거부했다. 따라서 사용자는 시스템 브라우저에서 인증할 수 있었지만 ID 토큰을 기다리는 Electron 렌더러와의 `window.opener` 관계가 없어졌고, 기존 `handleGoogleCredential`과 `/api/v1/auth/google` 호출이 실행되지 않았다. 흰 `gsi/select` 화면은 이 끊어진 팝업 조정 흐름의 증상이었다.

시스템 브라우저·loopback·PKCE 전환 뒤의 실제 코드 교환 실패는 별도 원인이었다. Google이 발급한 installed client JSON에는 client ID와 코드 교환 값이 함께 있었고, 실제 토큰 엔드포인트가 후자를 요구했다. 초기 구현과 서버 환경에는 client ID만 있어 사용자 인증과 callback은 성공해도 ID 토큰 교환을 완료할 수 없었다.

## 해결

- 웹은 기존 GIS 팝업과 웹 client ID를 유지했다.
- PC 앱은 별도 데스크톱 OAuth client로 시스템 브라우저를 열고 `127.0.0.1` 임의 포트의 일회성 callback을 받도록 변경했다.
- 요청마다 `state`, `nonce`, PKCE S256 verifier/challenge를 생성하고, 인가 코드 교환 뒤 ID 토큰의 issuer·audience·nonce·만료를 확인했다.
- Google access token·refresh token은 저장하거나 렌더러에 전달하지 않고, Jobis main frame·origin을 확인한 IPC로 ID 토큰만 기존 인증 처리에 전달했다.
- API는 웹과 데스크톱 client ID 두 audience를 허용했다.
- 배포 검사는 두 client ID가 없거나 형식이 잘못되면 실패하도록 변경했다.
- Google이 desktop client에 발급한 코드 교환 값을 요청에 포함하고, client ID와 함께 빌드 시 고정했다. 공개 클라이언트 패키지에서 추출 가능하므로 다른 서버 인증 비밀로 재사용하지 않는다.
- CI는 제한된 서버 환경 파일에서 값을 읽어 권한을 제한한 임시 env 파일로 빌드 컨테이너에 전달하고, ID와 교환 값 중 하나라도 누락되면 빌드를 중단한다.
- 2026-11-13 SSH로 `/etc/jobis/dev.env`와 `/etc/jobis/prod.env`를 실제 확인했다. 두 데스크톱 client ID는 형식이 유효하고 서로 같았으며, 파일 권한은 기존 `640 root:jobis-builder`를 유지했다. 값 자체는 출력하거나 기록하지 않았다.
- 같은 날 두 환경에 desktop client 코드 교환 값을 추가한 뒤 형식·개발/운영 일치·로컬 installed 자격증명 일치와 기존 파일 권한을 값 노출 없이 재검증했다.

관련 구현 커밋은 desktop `47f616d0`, web `0800c4f3`, API `6ef3c7b8`, infra `c8b396b1`, 코드 교환 보완 desktop `668044bf`, infra `8c9ad265`다. [MR !278](https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/278)은 이 기록을 포함한다. 로컬 Windows 앱은 실제 Google 계정 인증, loopback callback, 코드 교환, ID 토큰 binding 검증을 통과해 `Google 로그인이 완료되었습니다`를 표시했다. 점검 모드는 Jobis API 세션을 만들지 않으므로 develop 병합·새 앱 게시 뒤 전체 Jobis 로그인 상태는 별도로 확인한다.

## 재발 방지

- loopback 성공, 잘못된 state, PKCE, nonce·audience·issuer·만료, 취소, 시간 초과 테스트 추가
- Jobis main frame과 origin 이외의 IPC 호출 거부 테스트 추가
- PC 앱 렌더러가 GIS 스크립트 대신 데스크톱 브리지를 호출하는 브라우저 테스트 추가
- 웹/데스크톱 client ID 형식과 누락을 확인하는 CI 설정 테스트 추가
- desktop client ID와 코드 교환 값의 동시 존재·형식, 안전한 Google 실패 코드 분류 테스트 추가
- Google Cloud 설정, 서버 환경 파일, 새 앱 교체, 실제 계정 확인 절차 문서화

## 배운 점

브라우저용 OAuth 팝업을 시스템 브라우저로 단순 전달하면 로그인 화면 자체는 정상으로 보여도 원래 앱의 callback 계약은 유지되지 않는다. 데스크톱 앱은 브라우저 UI를 재사용하는 것이 아니라 시스템 브라우저에서 돌아올 명시적인 loopback·state·PKCE 계약을 가져야 한다. 플랫폼별 client를 분리하되 최종 Jobis 세션 발급과 계정 식별 규칙은 기존 서버 경계에서 재사용하는 편이 안전하다.
