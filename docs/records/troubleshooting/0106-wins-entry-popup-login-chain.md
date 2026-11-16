# TS-0106: 윈스 지원하기 새 창부터 로그인 재개까지 연쇄 중단

- **상태:** 해결
- **날짜:** 2026-11-13
- **영역:** desktop
- **관련:** 커밋 44e20e37·36d8bd62·62d3ba8c·600a86e7, ADR-0170

## 증상

윈스 공고에서 자동 지원을 시작하면 모델은 '지원하기 (새 창)'을 맞게 골랐지만 지원서에 들어가지 못했다. 고칠 때마다 다음 단계에서 다른 이유로 멈췄다.

1. 새 창이 `about:blank`로 열려 로딩만 돌다 닫혔다. 사용자는 이전에 500으로 거절당한 것으로 보고했다.
2. 로그인 대기로 바뀐 직후 작업이 `INPUT_JOB_STATE_CHANGED`로 멈추고 창이 닫혔다.
3. 로그인 뒤 작업이 `PC_INPUT_ACTION_UNCONFIRMED`로 멈췄다. 실행기 오류는 `page.evaluate: TypeError: Failed to fetch (api-mrs-apl.recruiter.co.kr)`였다.
4. 기본정보를 채우다 다음 단계 직전에 `PC_GENERIC_UNREAD_FRAME`으로 멈췄다.
5. 필수 칸 자료가 불확실하면 `PC_INPUT_MATERIAL_UNCERTAIN`, 다시 고르면 `PC_INPUT_OPTIONAL_REVIEW_REPEATED`로 멈췄다.

## 환경

Windows 11, Electron 45, Playwright 1.64.1(Chromium 1248). web-preview unpacked 빌드를 단계 모드(`JOBIS_STEP_AUTOMATION=1`)와 실제 앱 방식으로 실행했다. 개발 서버, 시험 계정, 윈스테크넷 '정보보호서비스 분야 경력 집중 채용'.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 새 창 문서 요청을 실행기가 막는다 | 요청 기록기: `GET /v1/applicant/modify-resume/login`이 통과했고 새로 막힌 요청이 없음 | 틀림 |
| 2 | 새 창 알림이 늦어 받기 구간이 끝난 뒤 정책이 닫는다 | 요청 13.4초 → page 이벤트 23.5초. 로컬 재현: 응답을 4초 늦추면 page 이벤트도 4.3초 뒤에 옴. 받기 대기는 약 2초 | 맞음 |
| 3 | 로그인 대기 중 서버 상태 검사 | `InputJobService.actionProgramContext`가 허용하는 상태에 `waiting_auth`가 없음. 대기 중 2초마다 프로그램 조회 | 맞음 |
| 4 | 로그인 뒤 재개 준비 요청이 사이트 정책에 막힘 | 오류 문구가 실행기 자체의 MRS 조회 실패. 로그인 route를 먼저 해제해 닫힌 이전 정책의 route(모두 차단)가 남음 | 맞음 |
| 5 | 다른 출처 영역은 실제 입력 영역 | 보이는 하위 프레임은 `https://www.google.com/recaptcha/api2` 하나뿐 | 틀림(입력 영역 아님) |
| 6 | 확인 필요 칸을 모델 후보에서 빼지 못함 | `genericAvailableObservation`이 선택 항목만 뺌 | 맞음 |

## 근본 원인

- Playwright는 window.open 새 창의 `page` 이벤트를 첫 문서 응답 뒤에 보낸다. 윈스 지원서 응답은 약 10초가 걸려 2초 대기 뒤 받기가 끝났고, 늦게 온 창을 '허용 안 된 새 창'으로 닫았다.
- 로그인 대기와 재개 준비에서 서버 상태 검사·route 해제 순서가 맞지 않았다.
- reCAPTCHA 영역을 읽지 못한 입력 영역으로 셌다.
- 필수 칸의 불확실 자료를 처리할 경로(사람 입력)가 없었다.

## 해결

- 목적지를 확인한 새 창 문서 요청이 있으면 최대 45초 동안 창을 기다린다(44e20e37).
- 로그인 대기 중에는 회원·만료만 확인하고, 새 정책 설치 전까지 로그인 route를 유지한다. 멈춰도 창을 닫지 않고 보관한다(62d3ba8c).
- reCAPTCHA 영역은 입력 영역으로 세지 않는다(44e20e37).
- 확인 필요 칸은 다람쥐 말풍선에서 입력받고, 선택지 대응표·영문 이름 규칙을 PC 앱과 서버에 넣었다(36d8bd62·62d3ba8c·600a86e7, ADR-0170).

## 재발 방지

- `tests/generic-entry-popup-slow.test.mjs`: 응답이 4초 늦은 새 창을 닫지 않고 작업 창으로 넘긴다(수정 전 실패, 수정 뒤 통과 확인).
- `tests/generic-user-input.test.mjs`, `tests/generic-option-alias.test.mjs`, `WebActionOptionAliasTest`, `WebActionMaterialResolverTest`의 영문 이름 사례.
- 단계 모드 진단(`__jobisRunnerError`, 요청 기록기)으로 PC_ 코드가 아닌 실행기 오류 문구를 바로 확인한다.

## 배운 점

- '500으로 거절'처럼 보이는 증상도 요청 차단이 아니라 이벤트 시점 문제일 수 있다. 요청·창 이벤트의 시각을 함께 남겨야 원인을 가를 수 있다.
- 실제 사이트 단계 시험은 한 군데를 고치면 다음 경계가 드러난다. 각 단계의 오류 문구를 그대로 남기며 진행해야 한다.
