# EXP-0099: 라디오 그룹 이력 입력과 변경 감지

- **상태:** 완료 (현재 페이지 native radio 범위)
- **날짜:** 2026-10-31
- **관련:** S15P31B103-174, ADR-0093

## 목적·가설 (검증 전)

기준 6d32eaa에서 radio는 미지원이다. HTML name/form/tree 경계와 문항 그룹을 함께 대조하고 승인한 이력의 표시 원문을 선택하면, 내부 코드가 같은 선택지도 안전하게 구분할 수 있다고 예상한다.

## 방법

기존 공개 합성 브라우저 시험에 RADIO 그룹을 추가한다. 같은 내부 코드, 다른 form의 같은 name, 중복 표시, disabled, 기존 선택, 요소 교체, 이벤트의 다른 선택, 조건부 추가 문항, 동의/숨김/이름 없는 제어 제외를 검사한다. 중앙 승인·웹 후보 검사와 실제 HTTP 공통 웹 승인→PC check→결과 재조회도 확인한다. 실제 채용 사이트·GPU·최종 제출은 사용하지 않는다.

## 결과

중앙 API 전체 295개, PC 전체 46개, 웹 개인 자료 64개 통과. PC/Web 타입 검사와 변경 웹 lint 통과. 실제 로컬 HTTP+공통 웹+Chromium 19흐름에서 학위 원문 ‘학사’ 승인→정확한 radio 체크→중앙 해시 대조→웹 재조회까지 확인했다. 공개 합성 양식과 H2만 사용했다. open Shadow DOM에서 같은 name의 그룹 분리도 확인했다. 화면 `174-radio-ui-20261031-fields.png`를 직접 확인했고, 합성 계정 탈퇴 후 시험 저장소 파일은 0개다.

첫 PC 시험은 23개 중 1개가 기대 오류 문자열 불일치로 실패했다. 실제 브라우저는 이벤트가 선택을 바꾸자 `Clicking the checkbox did not change its state`로 멈췄고 실행기는 재실행을 막았다. 시험이 기대하던 표현을 실제 오류에 맞춘 뒤 통과했다. 실패 로그도 `174-radio-pc-first-20261031.log`에 보존한다.

최종 로그: `test-runs/174-radio-api-full-20261031.log`, `174-radio-pc-final-20261031.log`, `174-radio-web-20261031.log`, `174-radio-browser-20261031.log`. Java 21/Maven test, Node 24/Chromium 1248, H2 격리 환경이다. 재실행은 services/api에서 Maven test, apps/desktop에서 `node --test tests/*.test.mjs`, apps/web에서 `node --test tests/personal/*.test.mjs` 및 `tests/personal/cover-letter-browser.mjs`를 사용한다. 마지막 브라우저 시험은 로컬 API/웹과 `JOBIS_TEST_MATERIALS=1` 설정이 필요하다.

## 한계

native 단일 radio만 대상이다. checkbox와 숨긴 input을 쓰는 커스텀 UI는 보류한다. 입력 확인은 임시저장 성공이 아니며, 모델의 자료 매칭 정확도 수치도 아니다.
