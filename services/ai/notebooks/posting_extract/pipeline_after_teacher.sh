#!/bin/bash
# 32B 교사 정답 생성이 끝나면 기준 측정 → 4B·2B·8B 학습·평가를 차례로 실행한다 (무인 실행용).
# 사용: cd ~/jobis-gpu && nohup bash pipeline_after_teacher.sh > logs/pipeline.log 2>&1 &
# 단계마다 결과 파일이 있으면 건너뛰므로, 중간에 끊겨도 다시 실행하면 이어서 한다.
set -uo pipefail
cd ~/jobis-gpu
source envs/vllm/bin/activate
V1=data/training/posting_extract/v1
EVAL="--manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288"
log() { echo "[pipeline] $(date +%F' '%T) $*"; }

# 0. 교사 정답 생성이 끝날 때까지 기다린다
while pgrep -u "$USER" -f "run_teacher.py .*32B" > /dev/null; do sleep 60; done
TRAIN_ROWS=$(grep -c '' $V1/labels_v3_32b_train.jsonl 2>/dev/null || echo 0)
log "교사 종료, 학습 라벨 ${TRAIN_ROWS}줄"
[ "$TRAIN_ROWS" -lt 2000 ] && { log "학습 라벨이 너무 적어 중단 (교사 로그 확인)"; exit 1; }

evaluate() {  # $1 태그, $2 모델 경로, $3 GPU 메모리 비율
  local out=$V1/labels_v3_$1_eval.jsonl
  if [ ! -s "$out" ] || [ "$(grep -c '' "$out")" -lt 200 ]; then
    log "평가 실행: $1"
    python run_teacher.py $EVAL --out "$out" --model "$2" --gpu-mem "${3:-0.85}" || log "평가 실패: $1"
  fi
  python compare_labels.py --ref $V1/labels_v3_32b_eval.jsonl --pred "$out" --manifest $V1/manifest_eval.jsonl \
    > "reports/compare_$1.json" && log "비교 저장: reports/compare_$1.json"
}

train() {  # $1 크기(2b/4b/8b)
  local name="Qwen/Qwen3-VL-${1^^}-Instruct"
  if [ ! -d "ckpt/$1/merged" ]; then
    log "학습 시작: $1"
    python train_sft.py --data $V1 --labels $V1/labels_v3_32b_train.jsonl --model "$name" --out "ckpt/$1" --epochs 1 \
      || { log "학습 실패: $1"; return 1; }
  fi
  evaluate "$1-sft" "ckpt/$1/merged"
}

mkdir -p reports ckpt
# 1. 학습 전 기준값
for size in 4b 2b 8b; do evaluate "$size-base" "Qwen/Qwen3-VL-${size^^}-Instruct"; done
# 2. 학습·평가 (주력 4B 먼저)
for size in 4b 2b 8b; do train "$size"; done
log "전체 완료"
