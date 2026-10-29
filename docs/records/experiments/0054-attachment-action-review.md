# EXP-0054: 사진·증빙 재조회와 행동 정답 검수

- **상태:** 진행 중 (입력 행동 검수 완료, 첨부 바이너리 검증 대기)
- **날짜:** 2026-10-29 시작
- **영역:** ai
- **관련:** S15P31B103-214, ADR-0074·0075, EXP-0051·0052

## 1. 목적·질문

2026-10-29 사용자 재개 지시로 사진·증빙 업로드, 전체 이력 저장·재조회와 실제 브라우저 행동의 학습 자료 적합성을 확인한다. 161개 결과 예제·32개 확인 기록 및 미검수 Trace를 기준선으로 고정한다.

## 2. 가설

첨부명/사진 표시 확인만으로 파일 동일성을 증명할 수 없다. 실제 재조회 파일 또는 표시 이미지와 승인 원본을 대조하고, 원자 행동의 사전 화면·자료 참조·실제 호출·결과를 연결하면 잘못된 업로드와 행동 정답 승격을 구분할 수 있다.

## 3. 방법

- 비교 대상: 기존 파일명/loaded 확인과 실제 원본 대조. 기존 시간 연결 후보와 사전 관찰/대상/자료/결과 검수 후 수용 행동.
- 바꾼 변수: 저장 후 첨부 검증 수준과 행동 검수 근거.
- 고정 조건: 사용자 승인 자료·동일 연구용 초안·최종 제출 금지·원본 불변·플랫폼 분할 유지. 제출 완료 지원서는 읽기만 한다.
- 지표: 원본 해시 일치/변환 이미지 판정, 저장 재조회 값 일치, 검수 수용/보류 행동 수와 원인, 개인정보 혼입/분할 누수.
- 표본: 우선 기존 WINS의 사진·성적/졸업 증빙을 확인하고 기존 여러 플랫폼 Trace를 검수한다. 같은 초안 재확인은 독립 완주 수를 늘리지 않는다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows PC, CPU 자료 검증 |
| 소프트웨어 | 저장소 Python 검증기, Playwright 전용 브라우저 |
| 모델·체크포인트 | 모델 학습·추론 없음 |
| 데이터 버전·해시 | 기준 dataset-v7-verified, cases 65febdd789403b1753c0baceff57329b400c037b74d7409874e7376b11b7062b |
| 시드 | 무작위 수집/분할 변경 없음 |

## 5. 실행 절차

원본은 Git 밖 `test-runs/214-attachment-action-20261029`에 보존한다. 아래 명령은 `services/ai`에서 실행한다. 기존 결과 묶음의 원본/분할/검수 파일은 `214-outcome-20261028/expansion-01/prepared-v9`다. 쿠키·인증 입력은 학습 자료와 녹화에서 제외하며, 원본 Trace 전체를 공개하지 않는다.

```powershell
python -m modeling.question_navigation.grounded_fill_dataset --episode <private>/wins-grounded-episode.candidate.json --review <private>/wins-grounded-review.candidate.json --trace <previous>/wins-chunk02.zip --manifest <prepared>/manifest.json --cases <prepared>/cases.json --splits <prepared>/splits.json --private-values <prepared>/private-values.json --out <private>/wins-actions-new
python -m modeling.question_navigation.grounded_fill_dataset --episode <private>/fis-grounded-episode.candidate.json --review <private>/fis-grounded-review.candidate.json --trace <previous>/fis-chunk03.zip --manifest <prepared>/manifest.json --cases <prepared>/cases.json --splits <prepared>/splits.json --private-values <prepared>/private-values.json --out <private>/fis-actions-new
python -m pytest tests/test_grounded_fill_dataset.py tests/test_demonstration_dataset.py tests/test_outcome_dataset.py tests/test_workflow_trace_index.py -q
ruff check modeling/question_navigation/grounded_fill_dataset.py tests/test_grounded_fill_dataset.py
```

비공개 준비 스크립트 `inspect_action_candidates.py`, `prepare_grounded_actions.py`, `audit_attachment_readback.py`도 같은 폴더에 보존했다. 입력 원본을 실행하거나 현재 공고로 대체하지 않는다. 검증기 구현은 `11c567d`, 저장 관찰 계약은 `a310c88`이다.

## 6. 결과

| 조건 | 입력 행동 정답 | 첨부 확인 |
| --- | --- | --- |
| 기준선 | 0 | 파일명/사진 loaded |
| WINS 기존 원본 검수 | 20 (test) | 사진·성적·재업로드 졸업 자료의 서버 식별자 재조회 |
| HRDMS 기존 원본 검수 | 4 (train) | 새 첨부 검증 없음 |

71개 실제 fill 호출을 조사했다. 우선 선택한27개 중 반복행 문맥을 보완한 뒤24개를 수용했다. 나머지47개는 이번 수용 범위 밖이며 모두 잘못된 행동이라는 의미는 아니다. 반복 프로젝트 입력의 같은 문구에 서로 다른 자료를 정답으로 넣을 위험을 발견해 실제 행 번호를 보완했다. 첫 프로젝트 번호는 당시 화면에 없어1개 보류했고, 시작/종료를 구별할 사전 문맥이 부족한 기간2개도 보류했다. 없는 관찰을 추가하지 않았다.

- WINS 출력 SHA: `60c4ca4436e6941c5958b88191071c32d1c0cb383f4dba6a66420e56959b7375`.
- HRDMS 출력 SHA: `2a102b9234fbb532632f783cf2a2de4b05b14c3f24ac049be7ec510bd9e438a0`.
- 출력 위치: `wins-actions-v1/test.jsonl`, `fis-actions-v1/train.jsonl`. 두 report의 reviewer_kind는 agent다. 후보 파일명은 유지했지만 실제 수용 여부는 report로 확정한다.
- 기존 결과 자료161개/32개는 그대로이며, 행동24개와 합쳐 독립 지원 흐름 수를 늘리지 않는다.
- 사진·성적·졸업 업로드4번 모두 HTTP200 응답이 있었다. 사진은 임시저장 조회 응답1개, 성적은5개, 복구 후 졸업은3개 응답에서 해당 fileUid가 일치했다. 첫 졸업 업로드의 fileUid는 저장 조회 응답에0개였다. 원문과 파일명만 보는 것보다 강한 저장 참조 근거지만 저장 파일 바이트 동일성은 아니다. `attachment-readback-review.json`에 응답 멤버·해시·JSON 경로를 보존했다.
- 원본 Trace에는 업로드 요청 바이트와 저장 PDF 본문이 없어 바이너리 해시 일치를 판정하지 못했다. 사진은 사이트 자르기 과정을 거쳤다. 사진/업로드 행동 정답은 아직0개다.
- 이번 실제 재조회 시도는 로드된 화면에서 `세션이 만료되었어요.` 응답을 받아 실패로 보존했다. 쿠키만 전달한 첫 컨텍스트는 화면 대기 timeout, 동일 사이트 sessionStorage까지 전달한 뒤 화면은 나타났지만 서버 인증은 만료 상태였다. DOM 표시를 로그인 유지 증거로 승격하지 않았다.
- 인증은 Trace를 종료한 뒤 진행했다. 비밀번호 안내 팝오버가 로그인 클릭을 가린 실패는 Tab 이동 후 해소했지만, `보안문자 자동 검증에 실패했습니다. 보안문자 6자리를 직접 입력해주세요.` 안내가 나왔다. 자동 승인 검토가 미저장 이탈 가능성과 추가 자동 로그인 반복 위험을 차단해 기존 탭을 보존하고 새 `지원서 수정` 탭의 사용자 인증을 요청했다.
- 신규 테스트17개를 포함해112개 통과(0.81초), Ruff 통과. 첫 음성 시험은 두 글자 검수 값이 기존 3자 이상 검사 기준에 못 미쳐1개 실패했고, 충분한 길이의 비공개 값 검수 시험으로 수정했다. 실측 속도는 CPU 테스트 시간이며 모델 성능이 아니다.
- 비공개 후보 조사 첫 실행은 HRDMS 원본에 `group` 키가 없어 실패했다. 기존 확정 case의 group_id로 명시해 재실행했으며 원본에는 키를 덧붙이지 않았다.

## 7. 해석

업로드 응답 성공, 화면의 파일명 표시, 저장된 파일 식별자 재조회, 파일 바이트 동일성은 서로 다른 검증 수준이다. 첫 졸업 자료는 HTTP200이었어도 저장 상태에서 사라졌으므로 성공 시연으로 쓰면 안 된다. 입력 행동은 사전 관찰·승인 자료·실행·저장 결과를 함께 비교해야 하며 같은 selector 해시만으로 반복행 문맥을 대신할 수 없다.

## 8. 한계·위협 요인

한 사용자의 기존 연구용 초안2개를 재검수한 결과이며 새 기업/완주를 추가하지 않았다. 입력 과제는 관찰 화면의 일부와 자료 참조를 제공하는 제한된 과제다. 전체 페이지 탐색, 선택·첨부 행동, 조건부 분기, 학생 모델의 실사용 정확도는 검증하지 않았다. test 플랫폼은 그대로 test에 두고 학습으로 이동하지 않는다. 사람 독립 검수·GPU 학습은 실행하지 않았다.

## 9. 결론과 다음 행동

입력 행동 검증 기능과24개 검수 자료를 반영한다. 사용자 재인증 후 첨부 다운로드/미리보기와 원본 파일의 비교 가능성을 확인하고 사진·첨부·선택 행동을 계속 보완한다. 214 전체 완료 조건을 충족하지 않아 기능별 커밋·push만 수행하고 develop 병합·배포 및 Jira 완료 처리는 하지 않는다. 최종 제출은 없다.
