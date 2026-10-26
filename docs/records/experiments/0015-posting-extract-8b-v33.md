# EXP-0015: 공고 분석 8B 학생 v3.3 증류

- **상태:** 진행 중
- **날짜:** 2026-10-26 ~
- **영역:** ai
- **관련:** EXP-0006·0011·0013·0014, ADR-0046(제안), S15P31B103-131, 코드 `feature/posting-extract-training`(`exp0015_8b.sh`)

## 1. 목적·질문

EXP-0011·0013·0014에서 4B 학습 설정(시드, 가중치 평균, rank 64, 3 epoch, v3.3 라벨 재학습, 다직무 2배)을 바꿔도 검수 정답 120건 엄격 정확도가 모두 81.5~82.9%로, 시드 분산 기준(2.14%p) 안에 머물렀다. 4B는 전체로는 32B와 비슷하지만 직무 단위 항목이 계속 낮다(검수 정답 120건, C 대 32B: jobs.name 70.0 대 76.7, jobs.location 78.3 대 87.5, jobs.count 93.3 대 99.2). 학습 설정이 아니라 학생 용량이 병목인지 확인한다. 8B 학생을 v3.3 라벨로 학습하면 직무 항목 차이가 줄어드는가.

## 2. 가설

8B v3.3(G)은 4B v3.3(E, 82.88%)보다 검수 정답 120건 엄격 정확도가 높고, 특히 jobs.name·jobs.location이 4B보다 32B에 가깝다. 다만 전체 차이는 시드 분산 기준(2.14%p) 안일 수 있다.

## 3. 방법

- 비교 대상: E(`ckpt/4b-v33-e2`, 4B, v3.3 라벨, 2 epoch), C + v3.3 후처리(83.03%), 32B v3.3(83.41%)
- 바꾼 변수: 학생 모델 크기(Qwen3-VL-4B → Qwen3-VL-8B-Instruct)
- 고정한 조건: 학습 라벨 `labels_v33_32b_train.jsonl`, v3.2 입력·프롬프트(`extract_v33`), LoRA rank 32·lr 1e-4·2 epoch·시드 20261023, 평가 200건(temperature 0, 출력 한도 12,288, 메모리 0.30), 채점 v3.3 후처리
- 지표: 검수 정답 120건(v2 60 + v3 60) 엄격·너그러운 정확도, 항목별 정확도, 형식 실패
- 판정(실행 전 고정):
  - G가 C + v3.3보다 2.14%p(EXP-0011의 max(2%p, 2d)) 이상 높으면 서비스 후보를 8B로 바꾸는 안을 ADR-0046에 제안으로 추가한다(서빙 비용 비교 필요).
  - 아니면 4B를 유지하고, jobs.name·jobs.location 차이(G − E)를 학생 용량 효과로 기록한다.

## 4. 환경

H200 NVL Device0(공용), vLLM 0.32.0+cu129, transformers 5.19.0, 같은 manifest(`data/training/posting_extract/v1`). 단계 시작 전 남은 메모리 50GiB 이상 대기(`gpu_wait.sh`).

## 5. 실행 절차

```bash
cd ~/jobis-gpu && setsid nohup bash exp0015_8b.sh > logs/exp0015.log 2>&1 &
```

결과: `ckpt/8b-v33-e2`, `labels_v33_8b-v33-e2_eval.jsonl`. 채점은 로컬 `score_gold.py`(GOLD_DIR=gold_v23, SAMPLE=gold_v23/raw/sample.jsonl).

## 6. 결과

측정 후 작성한다.

## 7. 해석

## 8. 한계·위협 요인

- 시드 1회다. 검수 정답은 Claude 작성 120건이다.

## 9. 결론과 다음 행동
