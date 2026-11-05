# TS-0076: 학교 검색어 ACK를 선택 완료로 오해한 재개 거절

- **상태:** 해결 — 검색어 보존 재개 경계, 전체 양식 완주는 별도
- **날짜:** 2026-11-05
- **영역:** desktop
- **관련:** S15P31B103-214, `138e3c6485525a91ae98dc4190ab5e80f2a80897`, [EXP-0132](../experiments/0132-packaged-repeat-material-flow.md)

## 증상

v14 실제 PC 패키지와 합성 지원서에서 값 입력·선택 10개와 행 추가 2개의 확인 영수증(ACK)을 받은 뒤 `PC_GENERIC_NOT_FILLABLE`로 멈췄다. 이어 살아 있는 화면의 보존 여부를 읽기 검사했으나 `PC_GENERIC_RESUME_VALUE_CHANGED`가 반환되어 재개가 거절됐다. 이 기록은 뒤의 **재개 거절 원인**을 다룬다. 처음의 잘못된 입력 대상 판단이나 전체 지원서 성공을 해결한 기록이 아니다.

학교 검색칸에는 승인된 학교 이름이 그대로 있었지만, 검색 결과의 학교를 선택한 것은 아니었다. 입력 영수증은 `verified: true`, 처리 현황은 `existing_unverified`였다. 두 기록은 서로 모순되지 않는다. 전자는 검색 문자열을 맞게 썼다는 증거이고 후자는 실제 항목 선택이 남았다는 뜻이다.

## 환경

Windows의 Jobis PC 패키지 v14, 저장소 Playwright/Chromium, 59개 필드를 가진 기존 합성 반복 지원서다. 실제 기업 사이트가 아니다. 당시 행동 모델은 `C1-complex-v4-e1-35c03a06948fd218`이며, 이 수정에서 가중치 변경·추가 학습은 하지 않았다.

원본 근거는 비공개 `test-runs/214-generic-integration-20261104/package-auth-1793844724073/`의 `flow-result.json`, `live-final-result.json`, `diagnosed-resume-once.json`, `diagnosed-resume-result.json`, `last-inferences-diagnostic.json`이다. 원문 값·인증 정보·개별 지원 자료를 Git에 복사하지 않는다. 원래 실패 결과도 그대로 보존한다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 실제 학교 문자열이 바뀌었기 때문에 재개가 막혔다 | 보존 영수증의 상태 해시와 `createGenericPausedSessions.inspect`의 조건을 대조 | 주원인 아님. 검사 대상에 들어가기 전 `status === confirmed` 조건에서 이미 탈락할 수 있었음 |
| 2 | `verified: true`인 모든 입력은 선택까지 완료된 것이다 | 학교 입력 영수증, 마지막 combobox 관찰, 처리 현황을 함께 확인 | 틀림. 검색어 fill ACK 뒤에도 선택은 미확정이며 후보 목록이 열려 있었음 |
| 3 | 미확정 상태를 모두 재개 허용하면 된다 | 신뢰 경계를 코드·변조 회귀로 확인 | 틀림. 원문·필드·자료 연결을 함께 확인하지 않으면 바뀐 내용도 허용할 수 있음 |
| 4 | 같은 검색어 ACK임을 엄격히 증명하고 선택 미완료 상태를 유지하면 재개할 수 있다 | 실제 Chromium 회귀에서 읽기 검사 후 옵션 선택으로 이어감 | 맞음. 원문 재입력·POST 없이 재개하며, 바뀐 검색어는 계속 거절 |

## 근본 원인

학교 검색은 보통 두 단계다. 먼저 이름을 입력해 검색하고, 다음에 결과 목록에서 항목을 고른다. 기존 재개 검사는 **이전 입력이 그대로 보존됐는가**를 확인해야 하는데, 모든 영수증에 **필드 처리가 끝났는가**라는 조건까지 강제로 요구했다.

`generic-paused-session.mjs`의 `inspect`는 처리 현황이 `confirmed`인 항목만 영수증과 대조했다. 선택 전 검색어는 정상적으로 `existing_unverified`에 남으므로, 값이 같아도 후보가 0개가 되어 `PC_GENERIC_RESUME_VALUE_CHANGED`로 잘못 분류됐다. 검색어 입력과 옵션 선택을 하나의 완료 상태로 취급한 것이 원인이다.

## 해결

수정 커밋은 `138e3c64`다. 다음 조건을 모두 만족하는 검색어 입력만 별도로 보존 확인한다.

- 기존 영수증이 verified fill이고, 대상이 combobox이며, 옵션 선택 확인은 아직 없다.
- 영수증의 입력 후 상태 해시와 재개 대상의 예상 상태 해시가 같다.
- 필드 식별자·operationId·materialRef와 tag/type/role/name/context가 동일하고, 현재 대응 항목이 유일하다.
- 현재 DOM 상태 해시도 같고 필드 식별이 모호하지 않다.

이 경우 `pendingSelectionOperations`로 남겨 재개하되 `confirmed`로 승격하지 않는다. history에는 `query_verified_selection_pending`, 진행 요약에는 `selection_pending`을 전달한다. 선택이 필요한 항목을 먼저 보여 주고, 실제 옵션 선택 후에만 선택 완료 증거를 인정한다. 원문이 달라지면 기존 `PC_GENERIC_RESUME_VALUE_CHANGED` 차단을 유지한다.

## 재발 방지

`apps/desktop/tests/generic-paused-session.test.mjs`의 「선택 전 검색어 ACK는 값 변경으로 오인하지 않고 재개하되 선택 완료로 승격하지 않는다」 회귀는 실제 Chromium으로 다음 경계를 확인한다.

- 검색어 입력 직후 confirmed 0, existing_unverified 1을 유지한다.
- 읽기 재개 검사에서 같은 영수증을 받아들이고 선택 대기 기록을 남긴다.
- 검색어를 바꾸면 재개를 거절한다.
- 올바른 상태에서 재개한 다음 동작은 원문 재입력이 아니라 옵션 선택이다. input 이벤트 수는 최초 1에서 늘지 않고, 쓰기 HTTP 요청은 0이다.
- 기존 첫 영수증은 바꾸지 않는다. 실제 선택 영수증이 생긴 뒤에만 confirmed 1로 바뀐다.

`generic-action-observation.test.mjs`에는 검색어 보존·선택 대기 history 분류 검사가 추가됐다. 이는 합성 브라우저의 실행 경계 검증이며 모델 일반화 정확도나 실제 사이트 완주율이 아니다. 이 문서 작성 중 완료한 입력이나 시험을 다시 실행하지 않았다.

수정 담당자가 이미 실행한 최종 근거는 아래와 같다. 검색어 재개 사례 1/1(사례 2.192초, 전체 2.536초), 관찰 2/2, 타입 검사 통과다. 중간 1회는 시험이 종료 콜백에서 input 횟수를 읽어 `undefined`를 얻은 단언 오류였고, 정상 보존 중인 live 화면에서 읽도록 시험만 바로잡았다. 제품의 재개 조건 결함과 이 시험 단언 오류를 구분한다.

```sh
# apps/desktop에서 이미 실행한 명령
node --test --test-name-pattern="선택 전 검색어" tests/generic-paused-session.test.mjs
node --test tests/generic-action-observation.test.mjs
npm run check
```

중앙의 재진입 이력 배정·정확한 필드 선택 후속은 별도로 진행 중이다. 이 TS를 그 작업의 완료 근거로 사용하지 않는다. 학교 선택 미확정 항목의 저장 차단과 원본 값 검증은 계속 유지한다.

## 배운 점

"입력한 글자가 보존됐다"와 "사이트의 선택 절차를 마쳤다"를 따로 기록해야 한다. 재개는 앞의 증명을 재사용해 남은 동작을 계속하는 기능이지, 끝나지 않은 선택을 완료로 바꾸는 기능이 아니다.
