#!/bin/bash
# EXP-0015: 8B 학생을 v3.3 라벨로 학습해 4B와 비교(학생 용량 효과).
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0015_8b.sh > logs/exp0015.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0015.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
X="--extract-module extract_v33"
log() { echo "[exp0015] $(date +%F' '%T) $*"; }

log "1) 8B v3.3 2 epoch 학습"
if [ ! -d ckpt/8b-v33-e2/merged ]; then
  wait_mem 50
  python train_sft.py $X --data $V1 --labels $V1/labels_v33_32b_train.jsonl --model Qwen/Qwen3-VL-8B-Instruct \
    --out ckpt/8b-v33-e2 --epochs 2 || { log "학습 실패"; exit 1; }
fi
log "2) 평가"
for _ in 1 2; do
  wait_mem 50
  python run_teacher.py $X --manifest $V1/manifest_eval.jsonl --out $V1/labels_v33_8b-v33-e2_eval.jsonl \
    --model ckpt/8b-v33-e2/merged --batch 64 --max-tokens 12288 --gpu-mem 0.30 && break
  log "평가 실패, 다시 시도"
  sleep 300
done
log "전체 완료"
