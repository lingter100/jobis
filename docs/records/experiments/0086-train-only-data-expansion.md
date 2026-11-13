# EXP-0086: GPU 대기 중 학습 분할과 첨부 흐름 확대

- **상태:** 완료 (CPU 수집·검수·포장)
- **날짜:** 2026-10-30
- **영역:** ai
- **관련:** S15P31B103-214, ADR-0086, EXP-0084·0062

## 1. 목적·질문

사용자가 GPU 점유로 추가 학습이 불가능할 때도 데이터 수집을 계속하라고 지시했다. 평가 자료를 다시 늘리지 않고 학습 자료와 부족한 첨부·저장 조건을 우선 보충한다.

## 2. 가설

기존에 검증한 CPU 수집·재실행 경로로 사용자 로그인 없이 신규 학습 행동을 확보할 수 있다. 새 seed/변형 수를 독립 플랫폼 수로 계산하지 않는다.

## 3. 방법

- 기준선: 공개929행동(train389/dev55/test485), 자체 합성3543행동. 원본·평가 분할 보존.
- 변경: 공개 train3과제만 seed60~159(300흐름)로 수집한다. 첫 배치 검수 후160~459도100seed씩3묶음 추가한다. 각 묶음 완료·원래 분할·중복 제외를 확인한다. 모델 성능을 보고 표본을 고르지 않는다.
- 자체 양식은 JPEG 사진/PDF 증빙·둘 다 없음·사진만·문서만의4조건을 train6양식에서 수집한다. 먼저 layout seed2730/variants4의24흐름을 검증하고,2731/variants30의180흐름으로 확대한다. 실제 개인정보가 없는 합성 파일이며 내용 이해가 아닌 파일 전달·저장 바이트를 검증한다.
- 고정: 기존 모델 프롬프트·화면 좌표·자료 참조 계약과 task별 분할. 기존 dev/test는 재수집/이동하지 않는다.
- 지표: 새 흐름 수, 저장/파일 바이트 또는 native 완료 증거, 변환 재실행 성공, 기존 자료와 중복 제외 후 순증, 분할 누출.
- 공개 행동은 임시저장/실제 채용 기능 성능과 구분하며, 새 자료를 EXP-0084에 중간 혼합하지 않는다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows CPU |
| 소프트웨어 | 기존 Python·headless Playwright |
| 모델·체크포인트 | 실행하지 않음 |
| 데이터 버전·해시 | 결과에 원본·출력 해시 기록 |
| 시드 | 공개60~459, 자체 양식 배치2730/2731 |

## 5. 실행 절차

학습 과제만 선택하는 옵션은 task별 분할을 변경하지 않고 필터링한다. 기존 source와 모델 자료는 덮어쓰지 않는다.

```bash
python -m modeling.question_navigation.miniwob_collection --source /private/miniwob-source --out /private/miniwob-train-60-159 --seeds 100 --seed-start 60 --training-only
python -m modeling.question_navigation.miniwob_action_dataset --source /private/miniwob-source --batch /private/miniwob-train-60-159 --prompt-source /private/fara-source/_prompts.py --out /private/miniwob-material-60-159
python -m modeling.question_navigation.local_form_lab --out /private/binary-train-source-v1 --variants 30 --layout-seed 2731 --training-only --binary-attachments
python -m modeling.question_navigation.visual_action_dataset --source /private/binary-train-source-v1 --prompt-source /private/fara-source/_prompts.py --out /private/binary-train-material-v1
```

공개 배치는 seed 시작값60/160/260/360, 각100개로 반복했다. `visual_action_extend`에는 기존 고정 평가 자료를 baseline으로, 검수한 새 자료를 addition으로 지정했다. 자체 양식은 기존7개 증강 묶음을 모두 exclude로 넣었다. 새 사례 분할 목록은 `case-splits.json`에 별도 기록하고 원래 분할 정책 해시와 구분했다.

## 6. 결과

| 조건 | 흐름 수·재실행 | 행동 수 |
| --- | --- | --- |
| 공개 seed60~159 | 300/300 통과 | 708 |
| 공개 seed160~259 | 300/300 통과 | 690 |
| 공개 seed260~359 | 300/300 통과 | 684 |
| 공개 seed360~459 | 300/300 통과 | 705 |
| JPEG/PDF 사전 시험2730 | 24/24 통과 | 331 (주 집계 제외) |
| JPEG/PDF 본 수집2731 | 180/180 통과 | 2485 |
| 단일 명령 연결 시험2732 | 6/6 통과 | 91 (주 집계 제외) |

공개 본 수집은1200흐름2787행동이다. 기존/새 묶음과 중복된55행동(배치 순34/8/6/7)을 제외해 **2732개 학습 행동 순증**이다. 중복 제거 후 신규 사례 식별자는1176개이며 독립 플랫폼1176개가 아니다. 공개 학습 묶음은389→3121행동, dev55/test485는 그대로다.

첨부 본 수집은 **2485개 학습 행동 순증**, 기존7묶음과 중복0개다. train6구성×30변형180흐름에서 입력1080/선택180/클릭360/체크132/첨부180/스크롤193/저장180/재조회180을 기록했다. JPEG90개와 PDF90개를 실제 업로드했고 수집 원본/서버 저장/새 context/변환 재실행에서 파일 바이트를 검증했다. 저장·재조회180/180, 수집 소요328.810초이며 모델 처리 속도가 아니다.

첨부 추가 묶음은 균형 기준선train662→3147행동, dev111/test110을 유지한다. 원래 사례 식별자는48→180개이며 그중132개가 신규 변형이다. 같은6개 구성과 자체 렌더러를 공유한다. 두 경로를 합쳐 **학습 행동5217개 순증**이며 GPU·모델 실행은0회다.

변환/포장 연결 시험은6흐름91행동 추가 후train753/dev111/test110,40초 내 완료됐다. 공개·첨부 본 묶음의 순증 집계에는24/6개 시험 흐름을 넣지 않았다. 기존 생성본은 보존하며 최종 묶음은 사례 분할 목록을 보완한 `binary-expanded-v2`, `miniwob-expanded-v2`다.

관련 CPU 단위 시험36개/Ruff 통과. 첨부 파일 변경, 경로 이탈, 기존 평가 사례의 train 전환, 신규 dev/test 혼입, 이전 증강 중복을 거절한다. 스크립트 재현 성공과 모델 정확도는 구분한다.

최종 감사에서 두 출력 간 전체 모델 예제 중복0, 각 출력 내 중복0, 사례 분할 누출0을 확인했다. dev/test JSONL은 원래 바이트와 동일하며 모든 참조 화면 해시가 일치한다. train/dev 전송 ZIP 무결성·원문 일치·test 원문 제외도 통과했다. GPU로 전송하거나 학습하지 않았다.

| 최종 묶음 | train / dev / test | train/dev ZIP 크기 | ZIP SHA-256 |
| --- | --- | --- | --- |
| binary-expanded-v2 | 3147 / 111 / 110 | 53165481 bytes | `db5973fc547882a56c205071aa0c78cf4a394fe7004e00242afc4996d013807c` |
| miniwob-expanded-v2 | 3121 / 55 / 485 | 59326579 bytes | `c9409fae4cd346aa494620c7a161466bd50c6ad1aff79e91d6f9594137915635` |

최종 report 해시는 첨부 `b0fd572aca3d84db7a736e5aa984984580e805ae02b6a3f338c4da5751df1721`, 공개 `4ac6f69bd5aa39d0d3948cde827ee72c65a448afc154bc2b1fab1128508356da`다. 파일별 데이터 해시와 원래 평가 해시는 비공개 `audit.json`에 보존했다.

원본 결과 위치: `test-runs/214-data-expansion-20261030/`.

## 7. 해석

GPU 점유와 무관하게 학습 자료를 확보할 수 있다. 이번 순증은 기본 입력/선택 행동과 JPEG/PDF 첨부·저장 흐름의 보충이며, 공개 train3과제와 자체 train6구성의 변형 확대다. 기존 배치 변화 실패가 개선되는지는 학습 전후 동일 평가로 확인해야 한다.

## 8. 한계·위협 요인

합성/공개 자료 확대는 실제 플랫폼 정확도를 증명하지 않는다. 같은 양식·공통 화면·중복 목표의 순증을 구분하고 원래 검증/시험 자료를 학습으로 옮기지 않는다.

## 9. 결론과 다음 행동

CPU 수집·변환 검수는 완료했다. 공개/자체 양식은 별도 묶음으로 유지하며 EXP-0084의 사전 등록 자료에는 중간 혼합하지 않는다. 후속 실험에서 두 자료의 배합과 전체 흐름 성공률을 비교한다. 실제 사이트 자료와 기존 평가 원본은 변경하지 않았다. 전체214 기능은 미완료이므로 feature 브랜치 commit/push까지만 하고 merge·배포하지 않는다.
