# 개인 지원 양식 연결

S15P31B103-172 / ADR-0053. 공개 자동 확인(171)과 분리된 회원 전용 경로.

> 이 문서는 현재 배포된 **서버 관찰 구현**의 계약이다. 2026-10-26 확정한 목표는
> [ADR-0054](../adr/0054-web-linked-local-application-runner.md)의 웹 연동 PC 자동 실행이다.
> 아래 수동 원격 화면 흐름은 새 제품의 기본 흐름이 아니다. PC 기기 인증·작업 수신 계약은
> 아직 구현 전이며 [전환 계획](../local-app-transition.md)에 따라 별도로 연결한다.

## 웹 흐름과 중앙 API

공고 직무 → 로그인 후 실제 지원 페이지에서 문항 확인 → 지원 페이지 열기 → 사용자가 로그인·선택
→ 현재 직무 확인 → 현재 문항 확인·저장 → 저장한 문항 조회.

아래 API는 /api/v1/application-form-workspaces 아래에 있다. 모두 Jobis 인증,
POST는 기존 CSRF가 필요하다. 응답은 no-store, 다른 회원의 ID는 404다.

| Method / 경로 | 요청 | 결과 |
| --- | --- | --- |
| POST / | {postingId, positionId} | 실제 카탈로그를 대조한 양식 전용 중앙 참조 |
| GET /{id} | 없음 | 본인 상태와 저장 관찰 |
| POST /{id}/open | {} | runner sessionId·명령 암호화 공개키·만료 시각 |
| POST /{id}/screen | {} | JPEG(base64)·토큰 제거한 페이지 주소 |
| POST /{id}/command | {key,iv,data} 암호문 | 사용자 클릭/입력/스크롤 결과 |
| POST /{id}/capture | {currentPositionConfirmed:true} | 중앙 저장·재조회 또는 needs_auth/unreadable |
| POST /{id}/revoke | {} | 회원/사이트 브라우저 종료·암호화 세션 삭제 |

임의 URL·소유자·중앙 ID·검수 플래그를 브라우저에서 받지 않는다. 공고/직무 변경 시 새 연결이 필요하다.
비밀번호 입력란이 보이면 needs_auth다. 사용자가 로그인 완료와 현재 직무를 직접 확인한다.
이 확인은 기계적 인증 증명이나 모든 조건부 문항 확인을 뜻하지 않는다. 현재 결과는 항상 partial이다.

## 중앙 저장·AI 계약

V7은 target/application/private observation 세 테이블을 추가한다. 기존 자료를 변경하지 않는다.
중앙은 카탈로그 조회 결과를 해시한 별도 참조를 발급한다. 수집기 ID를 전역 중앙 ID로 부르지 않는다.
관찰은 append-only로 저장하고 최신 포인터만 바꾼다. 기존 답변·자소서를 덮어쓰지 않는다.

중앙이 central-form-binding.v1과 runner의 session-form-capture.v1을
AI 내부 POST /internal/session-form/prepare로 전달한다. FORM_OBSERVATION_TOKEN이 필요하며 외부 웹 프록시는 노출하지 않는다.
AI는 회원/세션/출처/직무/분기/시각을 검증하고 private FormRequest와 사전검사를 반환한다.
중앙은 저장 직전 현재 카탈로그·revision·세션을 다시 대조한다.
form_binding_client의 /internal/application-form-bindings/{id} GET 제공 endpoint는 이번에 구현하지 않았고 실제 흐름에서 사용하지 않는다.

## 세션·제한

- 첫 지원 사이트: LG Careers 이메일 로그인. SNS·외부 인증·동의/초안 저장이 선행되는 단계는 미지원.
- 로그인 명령: RSA-OAEP SHA-256으로 감싼 AES-256-GCM 키, 회원/session AAD, nonce·60초 유효시간.
- 쿠키/storageState: runner 전용 암호화 볼륨. API·AI·DB로 전달하지 않는다.
- DB·AI: label/description/HTML 제약·직무 선택만 전달. 입력 답변·전체 HTML 제외.
- 세션: 명시 삭제/30일 미사용. 브라우저 유휴 10분/최대 1시간·동시 2개.
- 회원별 시간당 새 대상 10개/관찰 저장 30개, 세션별 명령 분당 200개.
- 필드 의미/분량 계산·다른 단계는 미확인. 생성/제출 승인 false.

## 운영 설정

API: FORM_WORKSPACE_ENABLED=true, RUNNER_TOKEN, FORM_WORKSPACE_AI_URL, FORM_WORKSPACE_RUNNER_URL.
runner: 별도 dev-runner.env의 RUNNER_TOKEN, RUNNER_VAULT_KEY(64 hex). API에는 vault 키를 제공하지 않는다.
개발 compose.runner.yml만 활성화한다. 실제 계정/세션/개인 화면/DB payload를 Git·로그에 넣지 않는다.
검증 결과는 EXP-0023에 기록한다.
