# TS-0111: 보안 경계 우회와 운영자 자격 증명 노출 해결

- 상태: 해결 (개발 반영 확인)
- 날짜: 2026-11-14
- 영역: 전 서비스
- 관련: S15P31B103-390~395, EXP-0183, ADR-0174

## 증상

비밀번호 변경 뒤에도 기존 재설정 링크가 성공했고, 외부 Forwarded가 프록시 IP보다 우선 해석됐다. 수집 오류 URL의 합성 인증 값이 로그·DB·공개 응답으로 노출됐고, 브라우저 최초 route 검사를 통과한 POST가 307 뒤 금지 경로에 도착했다. 목록 캐시는 서로 다른 날짜 1,000개를 그대로 보유했다. Git에 저장된 Jenkins 관리자 암호도 실제 인증에 성공했다. 비밀 값은 출력하거나 기록하지 않았다.

## 환경

검토 기준 c9589098. API·AI·웹·PC·runner·nginx·Jenkins 및 잠금 의존성을 검토했다. 기존 작업 385·389 및 열린 MR !283의 파일을 확인하고 해당 generic observer/redirect 구현은 수정하지 않았다. 현재 Jira/GitLab 사용자가 성동현임을 확인하고 별도 작업·worktree를 사용했다.

## 원인 추적

1. 세션 폐기만으로 password-reset 토큰이 무효화된다는 가설은 틀렸다. 새 회귀 2개에서 `Status expected:<409> but was:<204>`를 확인했다.
2. X-Forwarded-For 덮어쓰기로 IP 신뢰가 보호된다는 가설은 틀렸다. Spring의 RFC Forwarded 우선 해석을 실제 필터로 재현했다.
3. 최초 Playwright route 검사로 리다이렉트도 검사된다는 가설은 틀렸다. 합성 서버에서 후속 금지 POST 1회를 관측했다.
4. 오류 문자열을 진단으로 반환해도 안전하다는 가설은 틀렸다. HTTP 예외에 인증 query와 웹훅 URL이 포함됐다.
5. URL 검사 뒤 일반 HTTP 클라이언트 연결은 DNS 재조회 간극이 있었다. 기존 로고 수집기의 검증 IP 연결을 재사용했다.
6. Gitleaks 8.30.1로 2,923개 커밋을 검사해 23개 후보를 확인했다. 실제 관리자 자격 증명 1개와 테스트 키·해시·식별자·공개 이미지 다운로드 매개변수를 구분했다. 이 수치는 모든 비밀 탐지를 보장하지 않는다.
7. 이미지 경계만 보완해도 원문 수집이 안전하다는 가설은 성립하지 않았다. 고용24 iframe·robots·HTTP redirect·Chromium 하위 요청에서 합성 사설 요청과 본문 저장을 별도로 재현했다. 실제 채용 사이트가 악성 iframe 등록을 허용하는지는 검증하지 않았다.
8. Git 경로를 줄 단위 정규식으로 검사하면 한글 경로 인용이 우회됐다. Chromium에서도 초기 OOPIF와 직접 URL popup의 Frame 준비 시점이 달라 단일 페이지 CDP 세션으로는 후속 전송을 모두 검사하지 못했다.

## 근본 원인

인증·프록시·브라우저·HTTP 진단 경계에서 검증한 상태가 후속 처리까지 유지되지 않았다. 목록 캐시는 기간별 정리만 하고 전체 상한이 없었다. 운영자 암호의 과거 저장 예외도 유지되고 있었다.

## 해결

- reset 토큰을 비밀번호 변경의 기존 credential 잠금/트랜잭션에서 함께 폐기했다.
- nginx 최외곽·컨테이너 프록시에서 Forwarded를 제거했다. 개발 반영은 컨테이너 설정으로 적용하며 호스트 전체 nginx·운영 설정을 수동 변경하지 않았다.
- 공개 sources의 note를 읽지 않고 null로 반환하고, 수집·일일 실행·웹훅 진단은 오류 종류/HTTP 상태만 남겼다.
- 이미지 연결 IP를 고정하고 TLS 원래 호스트 검증·리다이렉트 검증·40MB 제한을 유지했다.
- 기간 캐시·동시 갱신을 8개로 제한하고 관련 시각도 정리했다.
- runner와 PC 초기 페이지에 후속 전송 검사를 추가했다. Google OAuth IPC는 해당 창의 주 프레임만 허용한다.
- Jenkins 암호를 교체하고 세션 seed를 갱신했다. 새 암호 HTTP 200, 이전 암호 HTTP 401을 확인했다. 관리자 API 토큰은 0개였다. 새 자격 증명은 저장소 밖 DPAPI 암호화 파일과 사용자/SYSTEM ACL로 보관한다.
- 자격 증명 파일 삭제·Git 제외·commit hook·CI의 파일 재등록 차단을 추가했다. 과거 Git 이력은 재작성하지 않았다.
- 확인한 공개 의존성 취약점은 최소 수정 버전으로 갱신하고 파서·서버·빌드 호환성을 검사했다. 수치는 EXP-0183 참조.
- 일반 수집 HTTP/robots는 검증 IP에 직접 연결하고 각 redirect 전 검사를 수행한다. 수집 Chromium 11개 launch는 같은 IP 경계를 쓰는 수명 제한 SOCKS5 프록시로 연결한다. DNS 재조회와 직접 fallback을 제거하고 혼합 배치·메서드·쿠키·TLS·history를 보존했다.
- 자격 파일 검사를 NUL 구분으로 바꾸고, OOPIF child session을 초기 실행 전에 보호했다. 직접 URL popup은 보호된 최초 GET bootstrap으로 유지한다. 로그인 보호·보존 창 수동 인계·자동 재개 수명주기도 회귀로 확인했다.

## 재발 방지

공격 조건과 정상 경로를 함께 회귀로 남겼다. 비밀 원문을 재출력하지 않고 탐지 위치·결과만 기록한다. AI 자체 리뷰와 사람의 승인/독립 리뷰를 구분한다.

## 반영 결과와 한계

최종 Linux 사전 검사 SUCCESS(API941·AI2,550·runner native22·인프라21), MR !308의 develop 병합 `def966d0f8b25c4366aeb3f992a82bbd827dd09e`, 개발 build264 SUCCESS를 확인했다. 공개 웹·API·AI health200, 미인증 me401, sources11개 모두 note=null이며 Windows0.1.0-preview.377도 같은 SHA다. API 소유권·파일·SQL, PC URL/IP 방어와 HTML 정제를 추가 검토했으나 전체 안전성을 보증하지 않는다. 수정 전 공개 sources11개 중 note가 있던7개에서 인증 매개변수 패턴은0개였다. 과거 전체 DB·로그의 노출이나 침해 여부는 조사하지 않았다. 원문 수집의 실제 내부망·외부 사이트 가용성은 합성 회귀 결과와 구분한다. 운영 배포·실제 지원서 제출은 수행하지 않았다.

## 해결 커밋

API `e65824bd`, 인프라·자격 경계 `32b36877`·`2cf1165d`·`cdf61bec`·`8ad69f3f`·`5607b817`, AI `c0b819dd`·`a18a4fd1`, runner/PC `ad8ee899`·`d32f3ebd`·`82671f28`·`73962855`, 의존성 `5c096d06`·`f3ea26b8`·`06a26089`·`a5dba4f6`. MR !308에서 scope별 커밋을 유지한다.

## 근거

- [OWASP 비밀 관리](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
- [Jenkins 세션 무효화](https://javadoc.jenkins.io/jenkins/security/seed/UserSeedProperty.html)
- [Tomcat 보안 공지](https://tomcat.apache.org/security-11.html)
- [Pillow 13 변경 내역](https://pillow.readthedocs.io/en/stable/releasenotes/13.0.0.html)
- [Soup Sieve 4 변경 내역](https://github.com/facelessuser/soupsieve/releases/tag/4.0)
- [minimatch 보안 공지](https://github.com/advisories/GHSA-g3hv-75wg-m249)
