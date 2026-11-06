# ADR-0095: DB 로그인 세션의 CSRF 갱신 시점 분리

- **상태:** 제안
- **날짜:** 2026-10-31
- **결정자:** 김태민 작업 에이전트 (174 통합 검증 중 발견한 공통 인증 오류의 수정안)

## 배경

웹은 문항 목록을 읽는 동안 PC 상태도 계속 확인한다. 그런데 조회할 때마다 보안 확인표인 CSRF 토큰이 바뀌면, 사용자가 승인 버튼을 누르기 직전에 받아 둔 확인표가 낡아 403으로 거절된다. 창을 새로고침하거나 입력 요청을 반복해 운 좋게 통과시키면 자동화가 불안정해진다.

실제 세션 쿠키를 사용하는 별도 시험에서 `GET /auth/me`가 기존 토큰을 바꾸는 현상을 재현했다. 우리 로그인은 DB의 `member_session` 쿠키를 매 요청 검사한다. Spring Security 7.1.1에서 `sessionCreationPolicy(STATELESS)`도 암묵적 인증 전략을 요구하는 설정으로 등록되어 SessionManagementFilter가 만들어진다. 이 필터의 NullSecurityContextRepository에는 이전 인증이 없으므로 매번 새 인증으로 처리되고 CsrfAuthenticationStrategy가 토큰을 제거한다. 상세 원인·실패 증거는 TS-0052다.

## 검토한 선택지

| 선택지 | 이점 | 문제 |
| --- | --- | --- |
| 403 뒤 승인 요청을 자동 재전송 | 화면 수정이 적음 | 입력 요청의 실제 수락 여부를 혼동하고 원인이 남음 |
| CSRF 검사 끄기 | 오류가 사라짐 | 다른 사이트에서 유도한 쓰기를 막는 보호를 잃음 |
| 요청 인증과 실제 로그인 경계를 구분 | 조회 중 승인 토큰이 안정되고 쓰기 보호 유지 | 인증 설정과 로그인 응답을 함께 검증해야 함 |

## 결정

세 번째를 선택한다. Servlet HttpSession의 자동 로그인 감지를 비활성화하고, SecurityContext는 현재 요청 속성에만 보관한다. 요청 캐시는 NullRequestCache로 두므로 로그인 전 URL 때문에 Servlet 세션을 만들지 않는다. 기존 DB 세션 필터의 회원·권한·만료 검사는 그대로 사용한다. CSRF 쿠키/헤더 비교, CORS, 관리자 권한, 비밀번호 변경 강제 필터도 유지한다.

일반/Google/관리자 로그인과 가입 성공, 명시적 로그아웃 응답에서만 기존 CSRF 쿠키를 만료시킨다. 다음 `/auth/csrf` 조회가 새 값을 발급한다. 쿠키의 HttpOnly·Secure·SameSite·경로는 기존 규칙을 따른다. 계정 CRUD·비밀번호 재인증·세션 DB 구조는 바꾸지 않는다. 비밀번호 변경/탈퇴는 기존처럼 DB 로그인 세션을 폐기하며 다음 로그인 성공 때 CSRF도 새로 시작한다.

## 결과

자동화 외 화면도 조회와 쓰기가 동시에 발생할 때 동일한 오류를 피할 수 있다. AuthenticatedCsrfLifecycleTest는 실제 DB 로그인 쿠키로 조회 후 토큰 유지, Servlet 세션 미생성, CSRF 누락/변조 거절, 로그인/로그아웃 쿠키 만료를 확인한다. 테스트 도우미의 `.with(csrf())`만으로는 이 문제가 드러나지 않으므로 실제 쿠키 흐름 검사를 유지한다. 변경은 기능 브랜치에서 검증하며 174 전체 기능 완료 전에 develop에 합치지 않는다.

근거: [Spring Security CSRF 설명](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html), [7.1.1 SessionManagementConfigurer 소스](https://github.com/spring-projects/spring-security/blob/7.1.1/config/src/main/java/org/springframework/security/config/annotation/web/configurers/SessionManagementConfigurer.java), [7.1.1 CsrfConfigurer 소스](https://github.com/spring-projects/spring-security/blob/7.1.1/config/src/main/java/org/springframework/security/config/annotation/web/configurers/CsrfConfigurer.java). 프로젝트 원인 판단은 문서만이 아니라 설치된 7.1.1 바이트코드와 수정 전후 실행으로 확인했다.
