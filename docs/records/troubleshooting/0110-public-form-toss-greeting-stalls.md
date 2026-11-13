# TS-0110: 로그인 없는 공개 지원서(토스·그리팅) 자동 입력 중단

- **상태:** 일부 해결 (토스는 끝까지 입력 확인, 그리팅은 필수 항목 입력 대기까지 진행. 그리팅 학력 구간의 이력 배정은 미해결)
- **날짜:** 2026-11-14
- **영역:** desktop, api
- **관련:** 커밋 `517402e5` `37c4f70e` `b77a4e9c` `79cff002` `ee53f1c5` `b379f5ef` `15d0cd72` `22341654` `bf6c5648` `4cb88d13` `e984dc4e` `64250b44` `48f86e1c` `3512ad73`, MR !293·!294·!295·!296, TS-0107, TS-0109

## 증상

사용자가 자리에 없는 동안 로그인이 필요 없는 공고만 골라 실제 앱으로 돌렸다. 최종 제출과 동의 체크는 하지 않았다.

토스 수시채용 개별 직무(공개 지원서):

1. 회사명 검색 뒤 고르기: `PC_GENERIC_OPTION_REQUIRES_USER`
2. 경력 한 건을 채운 뒤 '추가'를 눌러 생긴 빈 행: `PC_INPUT_SOURCE_RECORD_UNCERTAIN`
3. '지원하기' 클릭이 간헐적으로 `PC_GENERIC_REQUEST_BLOCKED_OR_EXPIRED` (`blockedExternalRequests:1`, `entryConfirmed:false`)
4. 사이트 기본 선택 '경력'의 비교: `PC_INPUT_ACTION_UNCONFIRMED` (원인 `WEB_ACTION_MATERIAL_MISSING`)
5. 재직 기간(년·월·일 조각 칸): 모델이 고르지 못함 → 넣은 뒤 `PC_GENERIC_EXACT_INPUT_MISMATCH` → `PC_GENERIC_OBSERVATION_TOO_LARGE`
6. '파일 첨부 (최대 50MB)' 반복 클릭: `PC_GENERIC_CLICK_NO_PROGRESS`
7. 선택지 없는 고르기 뒤의 첨부: `WEB_ACTION_PRIOR_ACTION_UNCONFIRMED`

그리팅 계열 공고:

8. 작업이 `observing`에서 진행 없이 만료(`PC_INPUT_SESSION_EXPIRED`)까지 멈춤. 오류 없음
9. '지원하기' 클릭: `PC_INPUT_ACTION_UNCONFIRMED`, 상세 `ERR_INVALID_URL`
10. 이메일주소 고르기: `PC_GENERIC_OPTION_REQUIRES_USER`
11. 연락처 입력: `PC_GENERIC_EXACT_INPUT_MISMATCH`
12. 학력 선택: `PC_GENERIC_SOURCE_OBSERVATION_INCOMPLETE`
13. 영수증 전달 `AUTHENTICATION_REQUIRED`(401) → `WEB_ACTION_RECEIPT_ACK_REQUIRED`(409)
14. 'Open calendar' 클릭: `PC_GENERIC_REQUEST_BLOCKED_OR_EXPIRED` (`PC_GENERIC_REQUEST_SCOPE_MISMATCH`)

## 환경

Windows 11, PC 앱 web-preview 빌드(`candidate-61324`~`61358`), Playwright 1.64.1, 개발 서버, 테스트 계정의 데모 이력(개정 10).
작업 기록(보호 저장소)과 관찰 기록을 inspector로 읽고, 멈춘 창의 화면 구조를 읽기 전용으로 확인했다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | (1) 승인 회사명과 같은 선택지가 없다 | 멈춘 창에서 목록 구조 확인 | 틀림. 선택지는 있었고(대화상자 안 메뉴, 사업자번호·주소가 붙은 글자) 목록으로 인식하지 못했다 |
| 2 | (2) 빈 행에 넣을 이력을 정하지 못한 것이 원인 | 묶음 관찰 기록 확인 | 일부 맞음. 실제로는 행이 둘이 되면서 먼저 채운 행의 칸 식별이 바뀌어 채운 행을 다시 배정하려 했다 |
| 3 | (5) 조각 칸에 값이 안 들어간다 | 조각 칸의 `aria-valuenow` 확인 | 맞음. 빈 조각에서 Backspace를 누르면 앞 조각으로 넘어가 그 값을 지웠다 |
| 4 | (7) 실행 뒤 드러난 선택지 없음이 이후를 막는다 | 서버 authorize의 임대 상태 조건 확인 | 맞음. `needs_review` 임대가 하나라도 있으면 거절 |
| 5 | (8) 지도 iframe을 읽다가 멈춘다 | 시험용 단계 표시로 멈춘 구간을 좁힘 | 맞음. 실행 환경 설치 중 `frame.evaluate`가 차단된 iframe(오류 문서)에서 끝나지 않았다 |
| 6 | (8) 리다이렉트 감시 세션 부착이 멈춘다 | 멈춘 창에서 CDP 세션 부착을 직접 시험 | 틀림. 부착은 정상 |
| 7 | (9) 주소 없는 iframe의 URL 해석 | 작업 기록에 오류 위치(파일·줄)를 남기게 한 뒤 재실행 | 맞음. `captureGenericRequestEvidence`의 `new URL('')` |
| 8 | (13) 영수증 전달 권한 문제 | 권한 검사 코드와 전달 기록 확인 | 틀림. 새 임대 상태 `not_selected`가 DB CHECK 제약에 없어 서버 오류가 났고, 오류 화면이 401로 보였다 |

## 근본 원인

- **선택 칸:** 표준 listbox만 선택지로 인식했다. 토스(대화상자 안 menu)와 그리팅(목록 역할 없는 영역)은 인식하지 못했다.
- **행 추가:** 사이트 규약이 없는 일반 양식에는 승인 이력을 다 쓴 뒤의 '추가'를 막는 규칙이 없었다.
- **날짜 조각 칸:** 년·월·일 조각으로 된 날짜 입력을 넣는 기능이 없었다.
- **첨부:** 파일 입력의 대체 단추가 행동 후보로 남았고, 0%에 멈춘 진행 막대를 업로드 중으로 보아 파일 재검토를 건너뛰었다.
- **실패한 고르기:** 실행 뒤에 선택지 없음이 드러나면 임대가 `needs_review`로 남아 이후 입력이 모두 거절됐다.
- **iframe:** 실행 환경이 없는 iframe의 `evaluate`는 끝나지 않고, 주소 없는 iframe의 URL 해석은 예외를 던진다.
- **이메일·연락처:** 자동완성 달린 이메일 칸에 목록 선택을 요구했고, 하이픈이 지워진 전화번호를 다른 값으로 봤다.
- **임대 상태 제약:** `e984dc4e`에서 상태 값을 추가하면서 DB CHECK 제약을 확인하지 않았다(내 결함).

## 해결

- 선택 칸: 메뉴형·목록 역할 없는 선택지 인식, 대표 이름 일치(`517402e5`, `4cb88d13`), 단추형 선택 칸은 실행 허가 전에 선택지 확인(`22341654`)
- 행 추가·빈 행·기본 선택·판단 못 한 선택 칸 처리(`b77a4e9c`), 선택 칸 누르기 방지(`15d0cd72`)
- 날짜 조각 칸 지원(`37c4f70e`, `79cff002`), 서버의 날짜 칸 이름 일치(`ee53f1c5`)
- 첨부 대체 단추 제외(`79cff002`), 대기 진행 막대 판정(`15d0cd72`), 서버의 첨부 재검토 전환(`b379f5ef`)
- iframe 시간 제한·주소 해석 보호(`bf6c5648`)
- 이메일·연락처·묶음 관찰 불완전 처리(`4cb88d13`)
- 서버 `not_selected` 상태(`e984dc4e`)와 제약 마이그레이션 V59(`64250b44`)
- 선택지 묶음 이름·달력 격자 단추(`48f86e1c`), 한 이력 값을 두 칸에 넣지 않기(`3512ad73`)

## 재발 방지

- `tests/generic-date-segments.test.mjs` 추가, `tests/generic-spinbutton-state.test.mjs` 기대값 갱신
- 서버 `WebActionSuggestionChoiceTest`(첨부 재검토), `WebActionMaterialResolverTest`(날짜 칸 이름) 추가
- 코드 없는 오류는 난 위치(파일 이름·줄)를 작업 기록에 남긴다(`failureWhere`)
- 자동 시험이 없는 수정: iframe 시간 제한, 선택지 사전 확인, `not_selected` 처리, 행 추가 제한. 실제 사이트 반복 실행으로만 확인했다.

## 남은 문제

- 그리팅 학력 블록: 이력 배정이 되지 않아 대부분 확인 필요로 남고, 고등학교 이력의 주야간이 대학교 블록에 들어간다.
- 달력 격자형 날짜(그리팅 생년월일)는 넣지 못한다.
- 토스 '채용 공고를 접한 경로', 그리팅 '지원경로'는 선택지와 이력 값이 달라 사용자에게 묻는다.
- 다른 공고 유형(데모데이·랠릿·고용24 등)은 아직 돌려 보지 않았다.

## 배운 점

- 오류 없이 멈추는 문제는 가설을 세우기 전에 "어느 구간인지"부터 좁히는 표시를 넣는 것이 빠르다.
- 서버에 새 상태 값을 넣을 때는 DB 제약(CHECK)을 먼저 확인한다. H2 테스트가 그 경로를 타지 않으면 통과해 버린다.
- 실행한 뒤에야 실패가 드러나는 동작은 서버에 흔적을 남긴다. 가능한 판정은 실행 허가 전으로 옮긴다.
