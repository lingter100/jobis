#!/bin/bash
# EXP-0010: 목록 정보가 없는 입력에서의 견고성과 목록 정보 드롭아웃 학습.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0010_robust.sh > logs/exp0010.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0010.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
log() { echo "[exp0010] $(date +%F' '%T) $*"; }

evaluate() {  # $1 모듈, $2 모델 폴더, $3 출력 태그
  wait_mem 50
  for _ in 1 2; do
    python run_teacher.py --extract-module "$1" --manifest $V1/manifest_eval.jsonl --out "$V1/labels_$3_eval.jsonl" \
      --model "$2" --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "평가 실패 $3"
  done
}

log "1) C(4b-v32-e2)를 목록 정보 없는 입력으로 평가"
evaluate extract_v32_nometa ckpt/4b-v32-e2/merged v32n_4b-v32-e2

log "2) 드롭아웃 라벨 재계산"
[ -s $V1/labels_v32d_32b_train.jsonl ] || python relabel.py --extract-module extract_v32_drop \
  --labels $V1/labels_v32_32b_train.jsonl --manifest $V1/manifest_train.jsonl --out $V1/labels_v32d_32b_train.jsonl

log "3) D(드롭아웃 30%) 4B 2 epoch 학습"
if [ ! -d ckpt/4b-v32d-e2/merged ]; then
  wait_mem 50
  python train_sft.py --extract-module extract_v32_drop --data $V1 --labels $V1/labels_v32d_32b_train.jsonl \
    --model Qwen/Qwen3-VL-4B-Instruct --out ckpt/4b-v32d-e2 --epochs 2 || { log "학습 실패"; exit 1; }
fi

log "4) D 평가: 목록 정보 있음 / 없음"
evaluate extract_v32 ckpt/4b-v32d-e2/merged v32b_4b-v32d-e2
evaluate extract_v32_nometa ckpt/4b-v32d-e2/merged v32n_4b-v32d-e2
log "전체 완료"
