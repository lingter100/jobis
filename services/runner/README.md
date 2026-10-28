# 문항 조회 실행기

2026-10-27부터 LG 자동 조회는 사용자 PC의 `node src/local-questions.ts <Jobis 문항 화면 URL>`로 실행한다.
[실행·중앙 저장 계약](../../docs/contracts/lg-question-collection.md), [ADR-0059](../../docs/adr/0059-lg-local-question-preview.md).
로그인 후 공식 모집 분야별 문항을 순회하며 웹에 저장한다. 설치 패키지/자동 입력은 후속 범위다.

아래는 호환을 위해 보존한 기존 **서버 수동 관찰** 경로이며 새 웹의 기본 흐름이 아니다.
# 개인 지원 페이지 runner

172의 LG Careers 이메일 로그인·현재 양식 관찰 전용이다. API를 거쳐 인증한 본인만 제어한다.
사용자가 로그인하고 현재 직무를 확인한 뒤 서버가 DOM의 문항 메타데이터를 읽는다.
지원서 저장·동의 기록·첨부·최종 제출은 제공하지 않는다. 전체 조건부 문항 수집 완료로 보지 않는다.

## 개발·시험

Node 24에서 `npm ci`, `npm run check`, `npm test`.
실제 Chromium 합성 회귀는 Playwright 브라우저 설치 후 `RUNNER_BROWSER_TEST=1 npm test`다.
`npm start`에는 RUNNER_TOKEN(32자 이상), RUNNER_VAULT_KEY(64 hex), 쓰기 가능한 RUNNER_STATE_DIR가 필요하다.
비밀은 명령 인수/로그/Git에 넣지 않는다. Docker 빌드는 저장소 루트에서
`docker build --target runtime -f services/runner/Dockerfile .`로 실행한다.

DOM reader는 AI 계약의 단일 파일을 참조하고 Docker 빌드에서 복사한다.
배포는 develop의 compose.runner.yml, 비루트 Chromium sandbox·공식 seccomp·읽기 전용 rootfs를 사용한다.
외부 포트/DB 비밀을 제공하지 않는다. 개발 전용 활성화이며 운영은 별도 승인 범위다.

## 제한과 복구

- 사용자 입력은 RSA-OAEP/AES-GCM으로 감싸 API가 읽을 수 없다. 명령은 회원/세션·nonce·60초 유효시간을 검사한다.
- 쿠키/storageState는 회원/사이트별 AES-GCM 파일이다. DB·AI에는 전달하지 않는다.
- 브라우저 최대 2개, 동일 회원·사이트 1개, 유휴 10분/최대 1시간. 재시작 후 저장한 세션으로 다시 연다.
- 30일 미사용 세션은 삭제된다. 명시 연결 종료는 실행 중 브라우저와 저장한 세션을 함께 삭제한다.
- LG 조회 POST는 lg-policy.ts의 확인한 정확한 주소만 허용한다. 미지원 조회는 실패로 보존하며 쓰기 요청을 자동 허용하지 않는다.
- SNS 로그인/외부 본인인증/양식 저장이 선행되는 단계, iframe·커스텀 필드는 지원을 보장하지 않는다.
- 스크린샷은 본인 API 응답으로만 전송하고 파일·로그에 보관하지 않는다. 입력 답변을 문항 관찰로 수집하지 않는다.

[중앙 계약](../../docs/contracts/session-form-binding.md), [ADR-0053](../../docs/adr/0053-authenticated-form-binding.md).
