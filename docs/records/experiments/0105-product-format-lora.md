# EXP-0105: 제품 자료 설명 형식 보강 LoRA 비교

- **상태:** 진행 중 (사전 기준 고정 후 학습 착수)
- **날짜:** 2026-10-31 시작
- **영역:** ai
- **관련:** S15P31B103-214, ADR-0099, EXP-0092·0104

## 1. 목적·질문

EXP-0104에서 C1은 제품 형식 평가 74/80, 잘못된 자료 2개·누락 4개였다. 제품이 실제로 보내는 짧은 설명과 참조 순서를 학습에 포함하면 오선택을 줄일 수 있는지 확인한다. GPU를 많이 쓰는 것보다 실제 입력과 같은 문제를 연습시키는 것이 목적이다.

## 2. 가설

기존 train/dev의 정답 자료를 유지하고 제품 형식과 후보 순서만 바꾸면, 새로운 정답을 지어내지 않고 배포 형식 차이를 줄일 수 있다. 기존 풍부한 관찰도 함께 학습해 회귀를 줄인다. 데이터 수 증가와 형식 변경을 함께 적용하는 탐색 실험이며 어느 한 변수만의 인과 효과라고 주장하지 않는다.

## 3. 방법

- 기준: EXP-0104 기본 4B와 C1. 새 후보 이름 C3, 기본 가중치에서 새 LoRA를 시작한다. 기존 C1 파일을 수정하지 않는다.
- 변경: 기존 train 396 + 제품 최소 설명/후보 순서 588 = 984. dev 80 + 변환 67 = 147. 빈 후보·중복 변환 204/13건 제외. 신규 실제 사이트 0개이며 588개는 새로운 사용자 시연이 아니다.
- 고정: 원본 train/dev 문항 유형 분할. test 원문은 변환/학습 패키지에서 읽거나 넣지 않는다. 평가 원문 80건의 SHA256은 EXP-0104와 같다. 기본 모델·rank/learning rate/seed 고정.
- 학습 예산 사전 결정: 2epoch, accumulation8, 246 optimizer step, 마지막 epoch 사용. dev loss를 기록하되 test 점수를 보고 checkpoint를 고르지 않는다. C1은 150step이므로 동등 연산량 비교가 아니다.
- 평가: 전체 정답/모델만 정답, 오선택, 누락, 보류, 오류, p50/p95, VRAM. 특히 오선택 2건을 유지하거나 늘리면 기본 후보로 승격하지 않는다. 감소하더라도 실제 사이트/다단계 입력·저장 검증 없이 제품 완료로 판단하지 않는다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | H200 NVL Device0, 실행 직전 여유 확인, 다른 프로세스 종료 금지 |
| 소프트웨어 | 기존 자체 GPU 환경, selection_train 재사용 |
| 모델·체크포인트 | Qwen3.5-4B revision851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a, 언어 attention LoRA r16/alpha32/dropout0.05, vision 고정 |
| 데이터 버전·해시 | train `eb331c45dd21d52befd0496ff4458e10dcd23e1227c56872f17985b095d82297`; dev `9cbc5e6a8015d77243f3dd29b5a02502c8ff2b527154011f17d935d44e054fdb` |
| 시드 | 214, BF16, LR1e-4, gradient clipping1.0, GPU 할당 상한22GiB·프로세스26GiB/남은8GiB/1시간 감독 |

## 5. 실행 절차

```bash
python -m modeling.form_agent.product_training --source <dataset-v3> --out <new-training-path>
CUDA_VISIBLE_DEVICES=0 python -m modeling.form_agent.selection_train --data <new-training-path> --model <verified-base> --model-ref <revision> --out <new-c3-path>/lora --epochs 2 --allow-shared-gpu --max-memory-gib 22 --checkpoint-selection final
# CPU에서 새 경로로 adapter 결합 후 EXP-0104와 같은 제품 평가를 1회 수행한다.
```

## 6. 결과

| 조건 | 제품 평가 정답 | 오선택 / 누락 |
| --- | --- | --- |
| C1 기준선 | 74/80 | 2 / 4 |
| C3 | 학습 진행 중 | 아직 평가하지 않음 |

원본 결과 위치: Git 밖 `test-runs/214-product-match-20261031`. GPU는 같은 이름의 214 전용 새 실행 경로다. 로컬/서버 train/dev 바이트 해시가 일치함을 확인한 뒤 시작했다. 모델·개인 자료·상세 추론/훈련 출력은 Git에 넣지 않는다.

## 7. 해석

학습 진행 중이므로 개선 여부를 판단하지 않는다.

## 8. 한계·위협 요인

고정 test는 이미 여러 후보에서 관찰한 회귀 평가다. 새로운 기업 정확도의 독립 추정치로 쓰지 않는다. 이번 자료 보강은 사람이 작성한 지원 이력이나 모델 추론 과정을 복제하는 것이 아니고, 기존 스키마 정답과 자료 ID 대응을 보존한 합성 변환이다. 브라우저 문항 탐지·파일 업로드·임시 저장의 새로운 성공 사례 수는 늘지 않는다. 학습 후 독립 양식/실제 저장 검증은 별도다.

## 9. 결론과 다음 행동

학습 완료 여부·선택 epoch·adapter 해시·메모리 반환을 확인한 뒤 고정 평가 1회 결과를 비교한다. 성능이 좋아졌다는 보고는 실제 결과가 나온 뒤에만 한다.
