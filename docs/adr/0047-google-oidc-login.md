# ADR-0047: Google OIDC 로그인과 명시적 계정 연결

- **상태:** 승인
- **날짜:** 2026-10-22
- **결정자:** 사용자

## 배경

ADR-0014에서 자체 이메일·비밀번호 인증을 먼저 구현하고 Google OAuth/OIDC 로그인을 후속 추가하기로 했다. 자체 계정이 이미 운영 가능한 상태이므로 Google 로그인은 기존 `app_member`와 세션을 재사용하면서도 Google이 발급한 외부 식별자와 비밀번호 자격증명을 분리해야 한다.

Google 이메일이 기존 자체 계정의 이메일과 같을 수 있지만 이메일 문자열만으로 계정을 병합하면, 이메일 재할당이나 제공자 권한 범위 변화로 다른 사용자의 자료에 접근할 위험이 있다. Google 신규 가입도 이용약관과 개인정보 수집·이용 동의를 생략할 수 없다. 웹은 정적 export이므로 서버 콜백용 Next.js Route Handler를 추가하지 않고 브라우저와 중앙 API로 인증을 완결해야 한다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| Google OAuth authorization code와 Spring OAuth2 Login | 표준 리다이렉트 흐름과 액세스 토큰 확장에 적합 | 서버 측 authorization request 상태와 콜백 경로가 필요하고, 현재 로그인에는 Google API 액세스 토큰이 필요하지 않음 |
| Google Identity Services의 ID 토큰을 중앙 API에서 검증 | 정적 웹을 유지하고 로그인에 필요한 최소 정보만 전달, 별도 client secret 불필요 | Google 스크립트와 공개 키 조회에 의존하며 액세스 토큰이 필요한 기능에는 별도 OAuth 동의 흐름 필요 |
| 이메일 일치 시 자동 연결 | 사용자가 연결 절차를 거치지 않음 | 이메일만으로 기존 개인 자료 계정과 병합되어 계정 탈취 경계가 약해짐 |
| 로그인한 사용자의 명시적 연결 | 기존 세션 재인증과 Google 본인 확인을 모두 거쳐 소유자를 확정 | 최초 1회 연결 단계가 추가됨 |

## 결정

Google Identity Services가 브라우저에 전달한 OIDC ID 토큰을 중앙 API로 보내고 서버에서 서명·만료·발급자·대상 클라이언트·이메일 검증 여부를 확인한다.

- 외부 계정의 불변 식별자는 Google ID 토큰의 `sub`만 사용하고 `member_oauth_identity`에 제공자와 함께 고유 저장한다.
- 이미 연결된 `sub`이면 연결된 `app_member`로 기존 Jobis 세션을 발급한다.
- 처음 보는 `sub`는 회원가입 화면에서 닉네임과 필수 동의를 받은 경우에만 새 `app_member`를 만든다. Google 전용 회원은 비밀번호 자격증명을 만들지 않는다.
- 같은 이메일의 기존 회원이 있으면 자동 병합하지 않는다. 사용자가 자체 로그인한 세션에서 현재 비밀번호와 Google 본인 확인을 다시 수행한 뒤 명시적으로 연결한다.
- 한 Jobis 회원에는 Google 식별자 하나만 연결하고, 한 Google `sub`는 Jobis 회원 하나에만 연결한다. 다른 Google 계정으로의 교체와 연결 해제는 별도 복구 정책이 마련될 때까지 제공하지 않는다.
- Google client ID는 API의 `GOOGLE_OAUTH_CLIENT_ID`와 정적 웹 빌드의 `NEXT_PUBLIC_GOOGLE_CLIENT_ID`에 같은 값을 넣는다. client secret과 Google access token은 사용하지도 저장하지도 않는다.

## 결과

- 자체 회원과 Google 전용 회원이 같은 `app_member`·`member_session`을 사용하므로 자소서 등 개인 API의 소유권 경계는 바뀌지 않는다.
- API는 Google 공개 JWK를 조회·캐시해 ID 토큰을 검증하므로 최초 검증과 키 교체 시 Google 네트워크 가용성의 영향을 받는다. 검증 실패 시 자체 로그인은 계속 사용할 수 있다.
- Google Cloud Console에 개발·운영 웹 origin을 등록하고 환경별 빌드와 API에 동일한 client ID를 설정해야 실제 버튼과 로그인이 동작한다.
- Google 계정 연결 해제·교체, Google 전용 회원의 비밀번호 추가, 계정 복구와 전체 기기 로그아웃은 별도 보안 정책과 함께 구현한다.
- 이후 Google API 접근 권한이 필요해지면 이번 로그인 ID 토큰을 재사용하지 않고 authorization code·PKCE·최소 scope·토큰 수명/폐기 정책을 별도 ADR로 결정한다.
