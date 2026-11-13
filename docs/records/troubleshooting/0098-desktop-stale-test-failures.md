# TS-0098: 규칙 변경 뒤 남아 있던 데스크톱 시험 실패 7건

- **상태:** 해결
- **날짜:** 2026-11-12
- **영역:** desktop
- **관련:** S15P31B103-214, ADR-0152, TS-0098 해결 커밋(같은 브랜치 `bugfix/S15P31B103-214-desktop-failing-tests`)

## 증상

develop(881b6bc7)에서 `apps/desktop`의 시험 파일 7개가 실패했다. 파일별로 `node --test tests/<파일>.test.mjs`로 실행했다.

| 시험 파일 | 실제 오류 문구 |
| --- | --- |
| `generic-question-pc-auth` | `No matching export in "synthetic-question-browser:./input-page-browser.ts" for import "openInteractiveInputReadback"` |
| `generic-multistep-resume` | `TypeError: Cannot read properties of undefined (reading 'ref')`, 수정 뒤 `PC_GENERIC_COMPLETED_ACTION_LOOP` |
| `generic-repeat-progress` | `TypeError: Cannot read properties of undefined (reading 'ref')` (기대: `WEB_ACTION_SOURCE_RECORD_UNCERTAIN`) |
| `generic-affordance` | `TypeError: Cannot read properties of undefined (reading 'element')` |
| `automation-preview-browser` | `Error: PC_PREVIEW_UNAVAILABLE` (기대: `PC_PREVIEW_AUTHENTICATION`) |
| `draft-recheck` | `Error: PC_INPUT_MRS_SCHEMA_CHANGED` |
| `mrs-paused-authentication` | 약 169초 뒤 `locator.isVisible: Target crashed` (기대: `PC_LOGIN_REQUIRED`) |

## 환경

Windows 11, Node.js v24.18.0, 저장소에 포함된 Chromium 1248, develop 881b6bc7. `npm test`로 전체를 한 번에 돌리면 끝나지 않아 파일별로 실행했다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 7건이 하나의 회귀에서 나왔다 | 파일별 오류 문구와 스택 비교 | 틀림. 원인이 서로 달랐다 |
| 2 | `reading 'ref'`는 관찰에서 요소가 빠진 실행기 결함이다 | 시험의 가짜 모델에 순번·관찰 이름·되먹임을 출력 | 틀림. 실행기가 선택 항목의 불확실한 자료를 멈추지 않고 보류한 뒤 계속 진행했고, 시험의 가짜 모델이 그다음 순번에서 이미 빠진 항목을 찾았다 |
| 3 | 다단계 재개의 `COMPLETED_ACTION_LOOP`는 재개 뒤 순번이 어긋난 것이다 | 재개 구간의 되먹임 출력 | 틀림. 종료 요청이 `additional_form_stage_observed`로 거절됐다. 시험 페이지의 "Next" 버튼이 마지막 단계에도 남아 있었다 |
| 4 | 미리보기 시험은 인증 판정 규칙이 바뀐 것이다 | 삼켜진 원래 오류를 임시로 출력 | 틀림. 원래 오류는 `Invalid URL`이었다. 주소가 아직 빈 프레임에 `new URL('')`을 호출했다 |
| 5 | 인증 일시정지 시험은 브라우저가 불안정하다 | 로그인 대기 반복문과 `inputAuthenticationRequired` 비교 | 틀림. 만료 시각이 지난 로그인 창을 "아직 로그인 전"으로 보는 규칙(78c8c678) 때문에 1ms 간격으로 끝없이 기다리다 대상이 죽었다 |

## 근본 원인

- **실제 결함 1건:** `inputAuthenticationRequired`와 `previewAuthenticationRequired`가 주소가 아직 정해지지 않은 프레임(빈 주소)에 `new URL()`을 호출해 `Invalid URL`로 실패했다. 미리보기는 이를 `PC_PREVIEW_UNAVAILABLE`로 바꿔 내보냈다.
- **시험이 낡은 6건:** 214 작업에서 실행기 규칙을 바꾸며 해당 시험을 함께 고치지 않았다.
  - 선택 항목의 자료가 불확실하면 멈추지 않고 보류한다 → 두 시험이 선택 항목으로 "멈춤"을 기대했다.
  - 다음 단계 버튼이 켜져 있으면 종료 요청을 거절한다 → 시험 페이지가 마지막 단계에도 버튼을 남겼다.
  - 이름 없는 제어는 클릭 후보로 내놓지 않는다 → 시험이 그 후보를 찾아 클릭 거절을 기대했다.
  - 기간 날짜는 시작·종료 두 칸의 안내 문구가 있어야 한다 → 합성 자료의 `contentList`가 비어 있었다.
  - `pc-agent.ts`가 `openInteractiveInputReadback`을 새로 가져온다 → 시험의 가짜 모듈에 그 이름이 없었다.
  - 만료 시각이 지난 로그인 창은 계속 기다린다 → 시험이 즉시 `PC_LOGIN_REQUIRED`를 기대했다.

## 해결

- `src/input-authentication.mjs`: 주소를 해석할 수 없는 프레임은 건너뛴다.
- `src/automation-preview.mjs`: 주소를 해석할 수 없는 프레임은 출처 미확인으로 보고 화면을 차단한다(`PC_PREVIEW_AUTHENTICATION`).
- 시험 6개를 현재 규칙에 맞췄다. 멈춤을 확인하는 항목은 필수 항목으로 바꾸고, 마지막 단계에서 "Next"를 숨기고, 이름 없는 제어가 후보에 없음을 확인하고, 합성 날짜 자료와 가짜 모듈을 보완하고, 만료 표시 로그인 창은 대기 중 취소로 확인한다.
- 7개 파일 모두 통과. 바꾼 두 소스를 쓰는 다른 시험 6개 파일(44개)도 통과.

## 재발 방지

- 실행기의 멈춤·보류·종료 규칙을 바꾸면 `generic-multistep-resume`, `generic-repeat-progress`, `generic-affordance`를 함께 돌린다.
- 한계: `npm test` 전체 실행이 끝나지 않는 문제는 그대로다. 그래서 규칙 변경 때 이 시험들이 빠진 채 병합됐다. 전체 실행을 고치기 전까지는 파일별 실행에 기대야 한다.

## 배운 점

- 같은 `reading 'ref'` 오류라도 실행기가 아니라 시험의 가짜 모델에서 난 것이었다. 스택의 첫 줄이 시험 파일인지 먼저 본다.
- 오류를 일반 코드로 바꿔 내보내는 곳(`PC_PREVIEW_UNAVAILABLE`)에서는 원래 오류를 봐야 원인이 보인다.
