# ADR-0169: 데스크톱 OAuth 코드 교환 값 패키징

- **상태:** 승인
- **날짜:** 2026-11-13
- **결정자:** 사용자
- **대체:** [ADR-0168](0168-desktop-google-oauth-system-browser.md)의 client secret 제외 결정

## 배경

ADR-0168에 따라 데스크톱 OAuth client ID, 시스템 브라우저, loopback redirect와 PKCE를 구현했다. 실제 Windows 앱에서 Google 계정 인증과 loopback callback까지 성공했지만 토큰 교환이 `invalid_request`로 실패했고, 안전한 오류 분류를 추가한 재검증에서 `DESKTOP_GOOGLE_OAUTH_TOKEN_CLIENT_SECRET_REQUIRED`를 확인했다.

Google은 데스크톱 앱을 비밀을 기밀로 유지할 수 없는 공개 클라이언트로 설명하면서도 client ID와 client secret을 함께 발급하며, 토큰 교환의 `client_secret` 필드를 선택적으로 정의한다. 이번에 발급한 desktop client는 실제 교환에서 그 값을 요구했다. 따라서 값을 빼는 기존 결정으로는 로그인을 완료할 수 없다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| client ID와 PKCE만 유지 | 앱 패키지에 추가 값을 포함하지 않음 | 실제 Google 응답이 client secret 누락으로 교환을 거부해 로그인 불가 |
| Jobis API가 인가 코드를 대신 교환 | 앱 패키지에 값을 포함하지 않음 | 로그인 전 공개 교환 API, loopback redirect·PKCE verifier 전달, 추가 실패 상태가 필요해 현재 최소 흐름보다 복잡함 |
| Google이 desktop client에 발급한 교환 값을 앱에 고정 | 현재 loopback·PKCE 흐름을 유지하고 실제 요구 조건 충족 | 공개 클라이언트 패키지에서 추출 가능하므로 서버 비밀로 간주할 수 없음 |

## 결정

Google이 해당 desktop client에 발급한 client secret을 인가 코드 교환 요청에 포함한다. 값은 Git에 커밋하지 않고 제한된 서버 환경 파일에서 빌드 시 읽어 client ID와 함께 앱에 고정한다. CI 명령줄에는 직접 노출하지 않고 권한을 제한한 임시 env 파일로 빌드 컨테이너에 전달한다.

이 값은 데스크톱 공개 클라이언트 특성상 앱에서 추출 가능하므로 API 키나 서버 인증 비밀로 사용하지 않는다. 보안 경계는 계속 요청별 PKCE, state, nonce, 임의 loopback 포트, ID 토큰 issuer·audience·만료 검증과 Jobis API의 세션 발급에 둔다. Google access token·refresh token·인가 코드는 저장하거나 렌더러로 전달하지 않는다.

## 결과

- 개발·운영 환경 파일에 `GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET`을 추가해야 하며 누락·형식 오류 또는 client ID만 있는 빌드는 실패한다.
- 로컬 수동 빌드도 ID와 교환 값을 함께 주입해야 한다. `build-info.json`에는 설정 여부만 기록하고 값은 기록하지 않는다.
- 앱 파일을 획득한 사용자는 값을 추출할 수 있다. 이 값만으로 Jobis 계정이나 서버에 접근할 수 없으며 PKCE와 사용자 인증을 우회하는 권한으로 취급하지 않는다.
- 실제 Windows 로그인 성공과 병합 뒤 Jenkins가 같은 환경 값을 사용한 새 앱을 게시하는지 각각 확인한다.
