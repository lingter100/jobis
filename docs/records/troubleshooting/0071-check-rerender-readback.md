# TS-0071: 체크 입력 뒤 DOM 교체의 재조회 실패

- **날짜:** 2026-11-04
- **영역:** ai
- **상태:** 완료
- **연결:** S15P31B103-214 · 수정 `dccf4b2f`

## 증상과 환경

고정 평가의 조건부 양식에서 체크 행동 뒤 `ElementHandle.set_checked: Element is not attached to the DOM`이 발생했다. 이 후속은 현재 공통 Python 실행기만 검사한다. `evaluation-code-*` 복사본, 이미 끝난 고정 평가 결과, 학습 자료와 모델은 바꾸거나 다시 실행하지 않았다.

Windows, Python Playwright Chromium 156의 별도 합성 DOM을 사용했다. 체크박스의 `change` 이벤트가 현재 값을 새 체크박스에 옮긴 다음 이전 노드를 교체하도록 했다. 실제 사이트·개인정보·GPU·모델 호출은 모두 0이다.

## 원인 확인

수정 전 신규 합성 1건에서도 같은 오류가 재현됐다. Playwright 기록은 다음 순서였다.

```text
performing click action
click action done
waiting for scheduled navigations to finish
navigations have finished
ElementHandle.set_checked: Element is not attached to the DOM
```

클릭이 전혀 안 된 것이 아니라, 클릭에 반응한 화면이 이전 체크박스를 버리고 새 체크박스를 그렸다. 이전 손잡이로 상태를 읽으려다 실패한 것이다. 같은 클릭을 다시 보내면 이미 켜진 조건이 꺼지거나 새로운 분기를 다시 만들 수 있으므로 입력 재시도는 해결책이 아니다.

PC 제품 실행기의 기존 `reconnectGenericTarget`도 이미 일어난 입력을 반복하지 않고 교체된 항목의 현재 값을 읽는다. 이번 Python 보완은 같은 원칙을 따르며 PC 코드는 변경하지 않았다.

## 수정

1. 관찰·자료 권한·원문 해시·현재 상태를 기존 절차대로 검사한다. 이미 원하는 체크 상태이면 클릭하지 않는다.
2. 아직 다르면 `set_checked`를 한 번만 호출한다. 예외가 나더라도 실제로 분리된 이전 핸들의 DOM 오류인 경우만 읽기 확인으로 진행한다. 다른 오류는 그대로 중단한다.
3. 같은 페이지 URL과 동일한 Frame 객체·URL 안에서 현재 체크 항목을 조회한다. 라벨·그룹·설명·필수 여부·읽기전용·비활성 등 기존 META 전체와 `tag/id/name/role/value`가 모두 일치해야 한다.
4. 후보가 정확히 하나이고 원하는 checked 값일 때만 확인한다. 후보 없음, 후보 둘 이상, 다른 frame, 페이지 변경, 값 불일치는 실패다. 다른 항목을 추측해서 선택하지 않는다.
5. 자료 권한·해시를 다시 확인한다. 기존 snapshot은 이미 사용됨으로 남겨 같은 동작을 재실행할 수 없게 한다.

입력 요소를 찾기 위한 ID를 하드코딩하지 않았다. 위 속성은 실행 직전 관찰한 원래 항목과 교체 후 항목을 비교하는 데만 사용한다. 새 함수는 읽기 전용이며 클릭·체크·저장을 수행하지 않는다.

## 검증 결과

`tests/test_check_rerender_readback.py`의 신규 동적 합성 9개 조건을 확인했다.

| 조건 | 결과 |
| --- | --- |
| false→true 입력 후 노드 교체 | 클릭1회, 새 노드 true, verified |
| true→false 입력 후 노드 교체 | 클릭1회, 새 노드 false, verified |
| 원래 원하는 값과 일치 | 클릭0회, 현재 값 확인 |
| 동일 속성·라벨의 현재 후보2개 | `CHECK_TARGET_AMBIGUOUS`, 추가 클릭0 |
| 이름 또는 라벨 변경 | `FIELD_METADATA_CHANGED`, 추가 클릭0 |
| 교체된 값이 기대와 다름 | `CHECK_MISMATCH`, 추가 클릭0 |
| 같은 모양의 항목이 다른 frame으로 이동 | `FIELD_METADATA_CHANGED`, 추가 클릭0 |
| 입력 뒤 페이지 URL 변경 | `PAGE_CHANGED`, 추가 클릭0 |

양방향 성공 사례에서는 같은 snapshot 재사용도 `STALE_OBSERVATION`으로 차단했다. Ruff 검사를 통과했다. 최초 시험 준비에서 빈 iframe body의 visible 대기가 잘못돼 attached 조건으로 바로잡았다. 모호성 fixture도 하나의 암시적 label 안에 input 둘을 넣으면 두 번째가 같은 label을 받지 않아, 실제 동일 label 두 개를 만들도록 수정했다. 실행기 수정 후 8개 조건 통과, fixture를 고친 모호성 1개만 재실행해 통과했으며 완료된 모델 평가를 반복하지 않았다.

비공개 근거: `test-runs/214-generic-integration-20261104/check-readback-before-executor.log`, `check-readback-after.log`, `check-readback-ambiguous.log`. 원본 로그는 Git에 넣지 않는다.

## 재발 방지와 한계

‘클릭 실패’와 ‘클릭 후 상태 확인 실패’를 구분한다. 화면이 바뀐 뒤에는 이전 동작을 재전송하지 않고 같은 의미의 유일한 현재 항목을 읽는다. 메타데이터가 달라졌다면 사람이 비슷해 보인다고 판단할 여지가 있어도 자동으로 이어가지 않는다.

이번 결과는 합성 DOM에서 체크 값이 유지되는지 확인한 CPU 회귀다. 서버 임시저장·새 세션 재조회·실제 사이트 범용성·모델 정답률 상승을 증명하지 않는다. 고정 평가에서 실패했던 조건부 2건은 기존 코드 조건의 실패로 그대로 남고, 새 실행기를 사용한 비교는 별도 버전에서 수행해야 한다.
