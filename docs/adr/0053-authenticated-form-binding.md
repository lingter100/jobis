# ADR-0053: 인증 양식 관찰과 중앙 직무 연결의 신뢰 경계

- **상태:** 제안 (서버 원격 화면·수동 관찰 기본 흐름은 ADR-0054로 대체)
- **날짜:** 2026-10-26
- **결정자:** 김태민. 중앙·runner 신규 구현 범위는 사용자 승인, 아래 세부 기술 계약은 구현 제안.

## 배경

171은 공개 Greenhouse 첫 양식을 확인한다. 로그인 이후 문항은 회원·직무·선택에 따라 달라진다.
develop 68d9ca5와 원격 브랜치에서 중앙 지원/직무 원장·세션 runner가 없음을 확인했다.
사용자가 중앙·runner 신규 구현을 직접 승인한 뒤 최소 범위로 저장·조회까지 연결하도록 요청했다.
동료 모델 변경은 그대로 병합한다. 실제 검증 사이트는 사용자가 LG Careers로 선택했다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| AI가 쿠키·전체 HTML 수집 | 한 서비스 | 세션 보관 경계·개인 답변 노출 |
| 공개 관찰 API에 개인 양식 추가 | API 재사용 | 공개 공유와 소유자별 분기 혼합 |
| 별도 runner + 양식 전용 중앙 기록 | 기존 자료 보존, 권한·직무·버전 확인 | 최소 저장 API와 실행기 추가 필요 |

## 결정

1. 중앙 MySQL에 form_workspace_target, form_workspace, private_form_observation을 추가한다.
   기존 공고·회원·공개 관찰 표를 변경하지 않는다. 중앙 API가 실제 카탈로그 공고/직무/지원 URL을
   조회해 대응을 확정한다. 양식 전용 중앙 참조이며 서비스 전체 공고·최종 지원 원장은 아니다.
2. Node 24 + Playwright runner는 별도 CPU 컨테이너다. 비루트 Chromium sandbox와 공식
   Playwright 1.64.1 seccomp를 사용한다. HTTPS 연결은 DNS 확인한 공인 IPv4에 고정하는
   proxy로 통과시켜 내부망·metadata 주소·DNS 재결합을 차단한다.
3. 사용자가 웹 연결 화면에서 직접 로그인/선택한다. 입력은 RSA-OAEP로 감싼 AES-GCM 키로
   암호화하고 회원/세션을 AAD로 묶는다. API는 암호문만 전달한다. runner storageState는
   별도 AES-GCM 키로 회원/사이트별 전용 볼륨에 보관한다. 명시 삭제/30일 미사용 만료,
   브라우저 10분 유휴/최대 1시간, 동시 2개, 명령 유효시간 60초/분당 최대 200개로 제한한다.
4. 첫 연결 사이트는 LG Careers 이메일 로그인이다. 공개 클라이언트와 실제 요청에서 확인한
   정확한 조회 POST 경로만 허용한다. 로그인 POST는 비밀번호 화면에서 사용자 조작 직후만 허용한다.
   지원서 저장·첨부·동의 기록·최종 제출을 허용하지 않는다. 동의/저장이 선행되는 단계,
   SNS·외부 인증·전체 대기업 호환은 지원을 보장하지 않는다.
5. session-form-capture.v1은 답변·쿠키·전체 HTML을 제외한 label/description/제약/선택 자료다.
   중앙이 회원/직무/분기/세션/5분 유효기간을 붙여 AI 내부 POST /internal/session-form/prepare를 호출한다.
   기존 form-preflight.v1 private snapshot으로 검증한다. 기존 HTTP binding GET 소비자는
   후속 독립 도구이며 이번에 해당 제공 endpoint를 구현했다고 표시하지 않는다.
6. 저장 직전 소유자·session·revision·현재 카탈로그 대상을 다시 확인한다. RPC 중 DB 잠금을
   유지하지 않고 마지막 트랜잭션에서 다시 대조한다. 사용자 조작 시 revision을 올린다.
   관찰은 append-only, 최신 포인터만 갱신한다. 회원별 시간당 생성 10개/관찰 저장 30개로 제한한다.
   조회는 회원 소유권, 변경은 기존 CSRF도 요구한다.
7. 현재 직무 연결과 로그인 완료는 사용자의 현재 화면 확인에 근거한다. 사이트 직무 의미를
   자동 검증한 것으로 보지 않는다. 미관찰 단계/분기·문항 의미/분량 계산은 미확인으로 보존한다.
   maxlength를 한국어 글자 수와 동일시하지 않는다. 저장 성공은 생성·제출 승인이 아니다.

## 결과

기존 171 공개 확인을 보존하며 개인 로그인 관찰을 추가한다. 개발 환경만 runner를 활성화한다.
배포 이미지는 SHA로 보존하고 기존 롤백을 따른다. 실제 로그인·중앙 DB 재조회·배포와 합성 시험을
EXP-0023에서 구분한다. 세션 연결 성공만으로 실제 로그인 뒤 문항 확인을 완료 처리하지 않는다.

참고: [인증 상태](https://playwright.dev/docs/auth), [비루트 실행](https://playwright.dev/docs/docker),
[공식 seccomp](https://github.com/microsoft/playwright/blob/v1.64.1/utils/docker/seccomp_profile.json).
seccomp SHA-256: cc3e61cabda6bbc1e53e54d27ba4d55a9d3be829b6dd1a596f4a7b31b1cc7849.
