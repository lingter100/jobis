# 공고 추출 서비스 품질 판정 계약

- 작성 이력: 김태민 / S15P31B103-118. [ADR-0040](../adr/0040-service-quality-acceptance.md).
- **CPU 소비 모듈 구현, 실제 모델 채택 전.** 이 CPU 모듈은 모델 실행·정답 비교·분할 도구를 재구현하지 않는다. 전달받은 문서별 채점표를 집계해 기존 제안 기준과 대조한다.
- 기존 [정책](../../services/ai/evaluation/collection/policy.json)은 `proposal_not_frozen`이다. 절대 지연·처리량·메모리 한계도 아직 미정이다. 이번 구현으로 기준을 동결하거나 모델 품질을 입증한 것이 아니다.

## 1. 입력과 담당 경계

입력 `posting-acceptance.v1`의 정확한 형식은 [Assessment](../../services/ai/app/ai/acceptance_contract.py)다. 최대 2,000개 문서, 한 모델 artifact·한 분할·한 측정 조건으로 묶는다. 고정 시험과 최근 시험, 첫 응답과 수정 후 응답, 8B와 32B, v2와 v3를 한 보고서에 섞지 않는다. 현재 입력 artifact는 v3만 받는다.

| 항목 | 전달 내용 |
| --- | --- |
| 평가 출처 | evaluation_id, data_kind(real/synthetic), reference_kind(independent_blind_human/teacher_assisted/agent/teacher), split(development/frozen_test/temporal_test) |
| 버전 | 125번 Artifact와 dataset/split/reference SHA-256. 모델·코드·prompt/schema/config 버전 미확인은 null |
| 동결·이용 | 평가 시작, 후보·자료·정답 동결 시각(시간대 포함), 시험의 튜닝 사용 여부, 이용 범위·누수 점검 상태 |
| assigned | 평가 전에 고정한 전체 document_id, 기업/양식 연결 group_id, 출처 계열, 핵심 IT/보조 구분, 유형 태그, 정답 문항 수·명시 조건 수, 읽을 수 있는 적격 원문 여부 |
| results | document_id, ok/failed/truncated/cancelled, 외부 채점 결과, 검증 상태. 미도착 결과는 행 없이 남김 |
| runtime | 하드웨어, cold/warm, end_to_end/model_only, 동시성·batch 크기, 전체 벽시계 시간, 요청별 실측 시간, 메모리 측정 종류·최대 MiB·관측 간격. 미측정은 null |

배정 목록은 모델 결과에서 성공 건만 골라 만들지 않는다. 한 원문의 문항·청크·직무를 독립 문서 여러 개로 부풀리지 않는다. 별칭·유사군·독립 문서 수·이용 범위의 사실 확인은 117·119번 점검에서 담당한다. 이 모듈의 ID 유일성 검사는 그 점검을 대체하지 않는다.

`results`는 아래처럼 **이미 채점된 판단**을 받는다. 이 모듈이 원문이나 모델 답을 읽어 해당 판단을 생성하지 않는다.

- `fields_correct`: company/position/experience/employment_type/location/schedule 중 정답의 상태·값·직무 범위를 함께 맞힌 필드. 미상/해당 없음도 정답 상태와 비교하며 필드를 평가에서 제거하지 않는다.
- `question_tp/fp`: 원문 문항·순서·범위를 포함해 1:1 대응한 문항 수/불필요하게 생성한 문항 수. FN은 배정 원장의 정답 문항 수에서 계산한다.
- `constraints_correct`: 명시된 필수 여부·최소/최대·단위·공백 규칙 등 개별 조건의 상태·값 일치 건수. 분모는 assigned의 expected_constraints다.
- `evidence_valid/total`: 출력 근거의 구조적 유효 건수/전체 건수. 의미 지지는 독립 원문 채점에서 확인하며 구조 유효성과 동일시하지 않는다.
- `critical_errors`: 지원 주소·일정·필수조건·문항/제한의 허위 생성, 직무 혼합 등의 오류 건수. 아직 검토하지 않은 성공 후보는 null이며 0과 다르다.
- `validated`: 소비 검증을 통과한 결과인지 표시. failed/truncated/cancelled에는 true를 허용하지 않는다.

이용 범위·사람 검수·누수·동결 시각은 호출자의 **선언**이다. 인증·암호 서명이나 독립 증명으로 취급하지 않는다. 두 명의 독립 검수와 불일치 조정, 동결 기록 원본은 별도 확인해야 한다. 129번의 실행 인계 자료와 이번 사람 채점표도 서로 다른 산출물이다.

## 2. 계산과 판정

| 지표 | 구현 규칙 / 기존 제안 기준 |
| --- | --- |
| 필드 macro | 6개 필드의 각각 `일치/전체 배정 문서` 평균, 95% 이상. 실패·잘림·취소·미도착은 일치 분자 0 |
| 문항 precision/recall | TP/(TP+FP), TP/전체 정답 문항, 각각 95% 이상. 실패 출력의 TP는 0, 미도착 문항은 FN에 남음 |
| 문항 없음 | 정답 문항 0인 문서에서 ok이며 FP=0인 비율을 별도 보고. recall의 빈 분모를 100%로 표시하지 않음 |
| 명시 조건 | 일치/전체 배정 원장의 명시 조건, 98% 이상 |
| 구조적 근거 | 유효/출력 근거, 100%. 빈 분모는 평가 불가 |
| 치명 오류 | 관찰 0건. 성공 후보의 미검토(null)는 근거 부족 |
| 검증 처리율 | 읽을 수 있는 적격 문서 중 ok+validated 비율, 80% 이상. 전체 배정 대비 성공률도 별도 보고 |
| 표본 | 기존 목표 고정 시험 200, 최근 시험 50. 고정 시험 유형별 최소 건수는 원본 policy에서 읽음 |

분모와 원래 outcome별 건수를 보존한다. **전체 평가**에 필요한 문항·조건·근거 등의 분모가 0이면 `not_evaluable`이다. 출처·핵심 IT/보조·유형별 하위 집계에도 같은 기준을 적용해 평균 뒤에 실패를 숨기지 않는다. 단, 문항 없음 유형처럼 하위 집계의 해당 지표 분모가 0이면 값 null과 `not_applicable`로 표시하며 점수를 더하지 않는다. 이 보수적 하위 집계 기준도 제안 상태이고 실제 표본을 본 뒤 사후 완화하여 통과시키지 않는다.

비율에 분자·분모와 Wilson 95% 구간을 함께 기록한다. 이는 독립 Bernoulli 가정의 참고값이며 기업·양식 상관을 처리한 구간이 아니다. 이 구간으로 모델 간 개선 유의성을 주장하지 않는다. 그룹별 paired bootstrap·LoRA 대비 오류 감소는 모델 담당의 비교 결과를 별도로 확인한다.

## 3. 시간·GPU 메모리의 의미

- p50/p95는 모든 배정 요청의 시작~종료/실패 시간을 받은 경우 nearest-rank로 계산한다. 일부 시간만 있으면 계산하지 않는다. batch 시간/건수를 요청 지연으로 복사하지 않는다.
- 처리량은 동일 전체 관찰 구간의 배정 건수/시간과 성공 건수/시간을 각각 분당 건수로 보고한다. 전체 벽시계 시간에는 재시도·실패도 포함한다. 단건 시간보다 전체 구간이 짧으면 입력 오류다.
- model_only 시간은 종단 서비스 지연 기준을 통과하지 않는다. cold/warm·동시성·batch 크기·하드웨어가 정책과 다르면 조건 불일치다.
- VRAM은 board_used/process_used/torch_allocated/torch_reserved와 최대 MiB를 구분한다. 보드/프로세스 관측에는 간격이 필요하다. 샘플 사이의 실제 순간 peak를 입증하지는 않는다.
- 기존 policy의 `runtime_proposals`는 토큰/동시성 실행 가설이며 합격선이 아니다. 향후 독립 dev 측정으로 절대 SLO를 정할 때 별도 정책 버전에 `runtime_acceptance`를 넣는다. 필드는 [RuntimeBudget](../../services/ai/app/ai/acceptance_gate.py)의 하드웨어/phase/동시성/batch/메모리 종류, p95 초 상한·성공 건/분 하한·MiB 상한이다. 해당 정책 전체를 시험 시작 전에 동결해야 한다.

## 4. 결과와 CPU 실행

`assess(Assessment, AcceptancePolicy)`는 순수 함수다. `collection_policy(dict)`는 기존 collection 정책 중 추출 절대 기준·표본·동결·런타임 기준만 읽으며 원본을 수정하지 않는다. 유효 정책과 평가표 해시를 보고서에 남긴다.

| decision | 의미 |
| --- | --- |
| blocked | 하나 이상의 조건 미달/오류. 근거 부족이 함께 있어도 모든 gate를 보존 |
| insufficient_evidence | 측정된 조건은 미달이 없으나 제안 정책·부족한 검수/측정 등으로 판단 불가 |
| eligible_for_manual_review | 이 단일 분할의 구현된 절대 기준 충족. 최종 채택 승인 아님 |
| invalid_input | CLI에서 잘못된 형식·누락 파일·모순된 수량 등을 거부 |

`adoption_allowed`, `publication_allowed`, `training_allowed`는 **항상 false**다. 고정+최근 시험, 기준선 대비 개선/퇴행, 탐색/발견, 실제 노출 최신성, 이용 범위·원문 검수 사실, 서비스 연결과 최종 채택 결정은 남은 검사로 보고한다. 모든 정책 항목이 자동 강제되는 것처럼 사용하지 않는다.

`services/ai`에서:

```text
python -m app.ai.acceptance_cli --assessment <채점표.json> --policy evaluation/collection/policy.json --report <새보고서.json>
```

종료 0은 수동 검토 후보, 2는 미달/근거 부족, 1은 입력·쓰기 오류다. 인자 사용법 오류는 argparse의 2다. 입력과 기존 보고서는 덮어쓰지 않는다. 쓰기 실패의 부분 파일도 보존하므로 새 이름으로 다시 실행한다. 원문 예외는 로그에 출력하지 않는다. 입력 파일은 JSON 최대 16MB, 정책 2MB이며 중복 키·NaN을 거부한다. 모델·GPU·네트워크·DB를 사용하지 않는다.

[합성 예제](../../services/ai/tests/fixtures/ai/acceptance.synthetic.json)를 assessment로 주면 제안 정책·소량 합성 자료이므로 종료 2다. 이는 실제 품질 점수가 아니다. 실제 평가표와 보고서는 접근 제한된 Git 밖 경로에 보존한다.

## 5. 다음 연결

117번에서 독립 검수·분할 사실, 119번에서 이용 범위·최신성·대표성을 확인하고 모델 담당이 원문 채점표를 인계한다. 독립 dev 결과로 SLO와 후보·정책·정답을 동결한 뒤 고정/최근 시험을 각각 대조한다. 그 전까지 118번의 **기준 동결·실제 수용 판단은 미완료**이며 CPU 구현 완료와 구분한다. 129번은 별도로 실행 자료·중앙 API 계약 인계를 기다린다.
