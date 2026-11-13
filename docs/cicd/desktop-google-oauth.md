# PC 앱 Google 로그인 설정

관련 결정: [ADR-0168](../adr/0168-desktop-google-oauth-system-browser.md)

PC 앱은 Google 로그인 화면을 Electron 안에 띄우지 않는다. 기본 시스템 브라우저에서 로그인하고 `127.0.0.1`의 임의 포트로 인가 코드를 받은 뒤 PKCE로 교환한다. 웹의 기존 OAuth client와 별도로 **데스크톱 앱** OAuth client가 필요하다.

## 1. Google Cloud에서 데스크톱 client 만들기

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials)에서 현재 웹 로그인 client가 있는 프로젝트를 선택한다.
2. `Google Auth Platform > Clients` 또는 `API 및 서비스 > 사용자 인증 정보`로 이동한다.
3. `클라이언트 만들기` 또는 `사용자 인증 정보 만들기 > OAuth 클라이언트 ID`를 누른다.
4. 애플리케이션 유형에서 **데스크톱 앱**을 선택한다.
5. 이름은 `Jobis PC`처럼 용도를 알 수 있게 입력하고 만든다.
6. 표시된 `...apps.googleusercontent.com` 형식의 **클라이언트 ID**와 함께 다운로드한 JSON의 `client_secret`을 준비한다.

데스크톱 앱 유형에는 승인된 JavaScript 원본이나 고정 리디렉션 URI를 추가하지 않는다. 앱이 매 로그인마다 `http://127.0.0.1:<임의 포트>/oauth2/callback`을 사용한다. Google은 데스크톱 앱을 비밀을 기밀로 유지할 수 없는 공개 클라이언트로 취급하지만 이번 client의 코드 교환은 발급된 `client_secret`을 요구했다([ADR-0169](../adr/0169-desktop-oauth-code-exchange-credential.md)). 이 값은 Git·채팅·로그에 남기지 않고 제한된 서버 환경 파일에서 빌드할 때만 읽으며, 패키지에서 추출 가능하므로 서버 인증 비밀로 재사용하지 않는다.

OAuth 동의 화면의 게시 상태가 `테스트`라면 로그인할 Google 계정이 테스트 사용자에 포함되어 있어야 한다. 외부 사용자에게 공개할 때는 앱 이름·지원 이메일·홈페이지·개인정보 처리방침 등 Google의 게시 요건을 별도로 충족한다.

## 2. 서버 환경에 client ID 넣기

개발과 운영 환경 파일에 같은 데스크톱 client ID를 추가한다. 값 앞뒤에 따옴표나 공백을 넣지 않는다.

```dotenv
GOOGLE_OAUTH_DESKTOP_CLIENT_ID=발급받은-client-id.apps.googleusercontent.com
GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET=다운로드한-installed-json의-client-secret
```

대상 파일:

- 개발: `/etc/jobis/dev.env`
- 운영: `/etc/jobis/prod.env`

웹용 `GOOGLE_OAUTH_CLIENT_ID`는 지우거나 바꾸지 않는다. API는 웹 client와 데스크톱 client를 모두 허용하고, develop의 PC 앱 빌드는 개발 환경 파일의 데스크톱 client ID와 코드 교환 값을 패키지에 고정한다. ID와 교환 값 중 하나라도 없거나 형식이 잘못되면 해당 CI 빌드를 중단한다.

## 3. 새 PC 앱 빌드와 교체

환경 파일을 먼저 수정한 뒤 이 변경을 `develop`에 병합한다. Jenkins의 개발 파이프라인이 API·웹을 배포하고 새 PC 앱 exe를 빌드·게시한다. Jenkins에서 다음을 확인한다.

1. `Verify and build` 성공
2. `Build desktop preview` 성공
3. `Backup and deploy` 성공
4. `Publish desktop preview` 성공

그 뒤 Jobis의 PC 앱 다운로드 화면에서 새 exe를 내려받는다. 실행 중인 구버전 Jobis 앱을 완전히 종료하고 새 exe를 실행한다. 기존 구버전에는 데스크톱 client ID와 새 IPC가 없으므로 그대로 두면 Google 로그인이 고쳐지지 않는다.

## 4. 실제 로그인 확인

1. 새 PC 앱에서 로그아웃 상태로 `/auth`를 연다.
2. `Google로 로그인`을 누른다.
3. 기본 브라우저에 Google 계정 선택 화면이 열리는지 확인한다.
4. 로그인·동의를 마치면 브라우저에 `Google 로그인이 완료되었습니다`가 표시되는지 확인한다.
5. PC 앱으로 돌아와 홈 화면으로 이동하고 로그인 상태가 표시되는지 확인한다.
6. PC 앱을 새로 고쳐도 로그인 세션이 유지되는지 확인한다.

웹 브라우저의 기존 Google 로그인도 한 번 확인한다. PC 앱 변경이 웹 GIS 팝업을 바꾸지 않았음을 확인하기 위한 회귀 점검이다.

## 문제별 확인

- `PC 앱용 Google 로그인이 아직 설정되지 않았습니다`: 새 client ID가 빌드에 포함되지 않은 앱이다. 서버 환경 파일과 Jenkins의 새 PC 앱 빌드를 확인한다.
- `DESKTOP_GOOGLE_OAUTH_TOKEN_CLIENT_SECRET_REQUIRED`: desktop client JSON의 `client_secret`이 환경 파일과 새 앱 빌드에 포함됐는지 확인한다.
- Google의 `redirect_uri_mismatch`: OAuth client 유형이 `데스크톱 앱`인지 확인한다. 기존 웹 애플리케이션 client ID를 PC 앱 변수에 넣으면 안 된다.
- `액세스 차단됨` 또는 테스트 사용자 오류: OAuth 동의 화면의 게시 상태와 테스트 사용자 목록을 확인한다.
- 브라우저에서는 완료됐는데 앱이 로그인되지 않음: 구버전 exe인지 먼저 확인하고, 새 앱에서 다시 시도한다. 여러 번 누르지 말고 진행 중인 한 요청을 완료하거나 취소한다.
- 401 `INVALID_GOOGLE_ID_TOKEN`: API의 `GOOGLE_OAUTH_DESKTOP_CLIENT_ID`와 PC 앱 빌드에 넣은 client ID가 같은지 확인한다.

로그·화면 캡처에 ID 토큰, 인가 코드, access token, refresh token을 남기지 않는다.
