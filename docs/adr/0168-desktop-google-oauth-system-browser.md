# ADR-0168: PC 앱 Google OAuth 시스템 브라우저 전환

- **상태:** 대체됨 (ADR-0169의 client secret 패키징 결정)
- **날짜:** 2026-11-13
- **결정자:** 사용자
- **대체:** [ADR-0161](0161-app-google-login-system-browser.md)

## 배경

[ADR-0047](0047-google-oidc-login.md)의 Google Identity Services(GIS) 팝업 방식은 웹 브라우저에서 정상 동작한다. 그러나 정적 웹을 포함한 Electron PC 앱은 외부 URL을 시스템 브라우저로 보내고 앱 내부 팝업을 거부한다. 이 경계에서 Google 계정 선택 화면은 시스템 브라우저에 열리지만 GIS가 원래 렌더러에 ID 토큰을 돌려줄 `window.opener`와 콜백 연결이 끊긴다. 사용자가 Google 로그인을 마쳐도 PC 앱의 Jobis 세션이 만들어지지 않는 원인이다.

Google OAuth 정책은 개발자가 제어하는 임베디드 사용자 에이전트에서 인증 요청을 처리하지 못하게 한다. 따라서 Google 화면만 Electron `BrowserWindow` 안에 허용하는 방식은 사용하지 않는다. 웹 로그인 동작은 유지하면서 PC 앱에 맞는 별도 인증 경계가 필요하다.

ADR-0161은 시스템 브라우저에서 웹 로그인을 마친 뒤 Jobis 서버가 별도 일회용 코드를 발급하는 방식을 제안했다. 이번 구현은 Google이 네이티브 앱에 제공하는 loopback redirect와 PKCE로 서버의 별도 코드 저장소·승인 화면 없이 같은 안전 경계를 충족하므로 그 제안을 대체한다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| Google URL을 Electron 팝업 안에 허용 | 기존 GIS 컴포넌트 변경이 적음 | 임베디드 사용자 에이전트 금지 정책에 어긋나며 `disallowed_useragent`와 세션 노출 위험이 있음 |
| GIS redirect 모드로 시스템 브라우저에 이동 | 웹 설정을 일부 재사용 | 시스템 브라우저와 Electron 세션이 분리되고 앱으로 안전하게 결과를 돌려줄 계약이 없음 |
| 데스크톱 OAuth client와 시스템 브라우저·loopback·PKCE 사용 | Google의 Windows 데스크톱 권장 흐름이며 앱 내부에 Google 비밀번호와 브라우저 세션을 노출하지 않음 | 별도 client ID와 로컬 콜백·IPC 구현, 배포 설정이 필요함 |

## 결정

웹은 ADR-0047의 GIS ID 토큰 콜백과 웹 애플리케이션 OAuth client를 유지한다. PC 앱에서만 다음 흐름을 사용한다.

1. Google Cloud에 애플리케이션 유형이 `데스크톱 앱`인 OAuth client를 별도로 만든다.
2. Electron main 프로세스가 요청마다 `state`, `nonce`, PKCE verifier와 S256 challenge를 새로 만든다.
3. `127.0.0.1`의 임의 포트에 일회성 콜백 서버를 열고 기본 시스템 브라우저로 Google 인가 URL을 연다.
4. 콜백의 `state`를 확인한 뒤 인가 코드를 PKCE verifier로 교환한다. 반환된 ID 토큰의 issuer·audience·nonce·만료를 앱에서 먼저 확인한다.
5. main frame과 Jobis origin이 일치하는 좁은 preload IPC에 ID 토큰만 한 번 반환한다. 렌더러는 기존 `/api/v1/auth/google` 경로를 사용해 Jobis HttpOnly 세션을 발급받는다.
6. API는 `GOOGLE_OAUTH_CLIENT_ID`와 `GOOGLE_OAUTH_DESKTOP_CLIENT_ID` 중 하나를 audience로 가진 ID 토큰만 허용한다.

Google access token·refresh token·인가 코드는 저장하거나 렌더러에 전달하지 않는다. OAuth client ID는 공개 식별자이므로 PC 패키지에 빌드 시 고정한다. client secret을 PC 앱에 두지 않는 초기 결정은 실제 Google 코드 교환이 값을 요구함을 확인한 뒤 [ADR-0169](0169-desktop-oauth-code-exchange-credential.md)로 대체했다. 동시에 하나의 로그인만 진행하며 취소·시간 초과 시 loopback 서버와 메모리 상태를 닫는다. 임의 외부 링크를 Electron 내부에서 열지 않는 기존 정책은 유지한다.

## 결과

- 웹과 PC 앱은 같은 Jobis 계정·세션 API를 사용하지만 Google 인증 시작 방식과 client ID를 플랫폼별로 분리한다.
- PC 앱의 Google 로그인·계정 연결·Google 재인증은 모두 시스템 브라우저 흐름을 재사용한다.
- 개발·운영 API 환경 파일에 데스크톱 client ID를 추가하고, PC 앱을 새 client ID가 포함된 버전으로 다시 빌드·게시해야 한다.
- 설정이 없거나 client ID 형식이 잘못되면 CI가 배포를 중단한다. 이미 배포된 구버전 PC 앱은 새 흐름을 사용할 수 없으므로 사용자가 최신 버전으로 교체해야 한다.
- 자동 테스트는 PKCE·state·nonce·audience·취소·시간 초과·IPC origin 경계를 검증한다. 실제 Google 계정 로그인은 Google Cloud 설정과 사람이 완료하는 동의 화면을 포함하므로 배포 뒤 별도로 확인한다.
