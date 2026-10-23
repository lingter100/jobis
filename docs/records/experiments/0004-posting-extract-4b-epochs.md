# EXP-0004: 공고 분석 학생 모델 학습 epoch 1과 2 비교

- **상태:** 진행 중
- **날짜:** 2026-10-23 ~
- **영역:** ai
- **관련:** EXP-0003, EXP-0005, EXP-0006, S15P31B103-131, `services/ai/notebooks/posting_extract/overnight_20261023.sh` (99dd22c)

## 1. 목적·질문

EXP-0003에서 4B 학습(1 epoch)은 32B와 항목 일치율 77.6%로, 8B(80.3%)와 2.8%p 차이였다. 학습을 한 번 더 반복(2 epoch)하면 4B가 8B 수준에 다가가는가, 아니면 과적합으로 지어낸 값·형식 실패가 늘어나는가.

## 2. 가설

- 학습 손실이 1 epoch 끝에도 계속 내려가고 있었으므로(4B train_loss 0.0433), 2 epoch에서 일치율이 1~3%p 오른다.
- EXP-0003 오류 분석상 남은 차이의 상당 부분은 라벨 규칙의 모호함(제목 범위 22건, 마감 정밀도 42건, 직무명 단위)이라, epoch를 늘려도 이 항목들은 거의 그대로다.
- 지어낸 값 비율은 크게 변하지 않는다(10% 안팎).

## 3. 방법

- 비교 대상: 4B 1 epoch(EXP-0003 결과, `compare_4b-sft.json`) vs 4B 2 epoch. 참고: 8B 1 epoch
- 바꾼 변수: `--epochs 2` 하나
- 고정한 조건: EXP-0003과 같은 학습 데이터(2,591건)·LoRA r=32·학습률 1e-4·grad_accum 16·시드 20261023, 같은 평가 200건·생성 설정(출력 한도 12,288, batch 64, 공백 전용 토큰 금지)·`compare_labels.py`
- 지표: 항목 일치율, 항목별 일치율, 지어낸 값 비율, 형식 실패 수, train_loss. 오류 유형(누락·지어냄·포함 관계·값 차이·직무 수 차이)도 EXP-0003과 같은 방식으로 센다
- 표본: 평가 200건
- 판정 기준(실행 전 고정): 일치율 +1%p 이상이고 지어낸 값·형식 실패가 늘지 않으면 2 epoch를 기본값으로 바꾼다. 아니면 1 epoch 유지

### 3.1 범위 확장 (2026-10-23 21:35, 실행 전 추가)

- 비교 대상에 **8B·2B의 2 epoch**를 더한다. 가설: 8B는 +1%p 안팎, 2B는 형식 실패(42건)가 크게 줄어든다(형식 학습이 덜 된 상태라고 본다).
- 야간에 Device0 하나로 두 실험 줄을 동시에 돌리기 위해 **평가 vLLM 메모리 비율을 0.85 → 0.30**으로 낮춘다. 생성 설정(temperature 0, 출력 한도 12,288, batch 64, 공백 토큰 금지)은 같다.
- 이 설정 차이의 영향을 재기 위해 **기존 4B 1 epoch 체크포인트를 0.30 설정으로 다시 평가**한다(`4b-sft-mem030`). 기존 결과(0.85)와의 차이를 측정 잡음의 하한으로 보고, epoch 비교는 같은 0.30 설정 결과끼리 한다.
- 21:24에 단독으로 시작한 4B 2 epoch 학습(`logs/exp0004_4b_e2.log`)은 14/324단계에서 중단하고 위 스크립트로 다시 시작했다(평가 메모리 설정 충돌 방지). 중단한 실행의 결과는 쓰지 않는다.

## 4. 환경

EXP-0003과 같다(H200 NVL Device0, vLLM 0.32.0+cu129, transformers 5.19.0, 코드 `feature/posting-extract-training` 5e89bfb, 수정 없이 인자만 변경).

## 5. 실행 절차

실제 실행은 `overnight_20261023.sh` lane1(4B·8B 2 epoch, 대조 평가)·lane2(2B 2 epoch)로 한다. 아래는 단계별 같은 명령(평가는 `--gpu-mem 0.30` 추가).

```bash
cd ~/jobis-gpu && source envs/vllm/bin/activate
V1=data/training/posting_extract/v1
python train_sft.py --data $V1 --labels $V1/labels_v3_32b_train.jsonl --model Qwen/Qwen3-VL-4B-Instruct --out ckpt/4b-e2 --epochs 2
python run_teacher.py --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --out $V1/labels_v3_4b-sft-e2_eval.jsonl --model ckpt/4b-e2/merged
python compare_labels.py --ref $V1/labels_v3_32b_eval.jsonl --pred $V1/labels_v3_4b-sft-e2_eval.jsonl --manifest $V1/manifest_eval.jsonl > reports/compare_4b-sft-e2.json
```

로그: `logs/exp0004_4b_e2.log`

## 6. 결과

측정 후 작성한다.

## 7. 해석

## 8. 한계·위협 요인

- EXP-0003과 같이 기준이 32B 출력이다.
- 같은 시드로 한 번만 실행해 실행 간 편차를 모른다. 1~2%p 차이는 편차 안일 수 있다.

## 9. 결론과 다음 행동
