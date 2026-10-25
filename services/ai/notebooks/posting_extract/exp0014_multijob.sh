#!/bin/bash
# EXP-0014: 직무가 여러 개인 공고를 2배로 학습(데이터 재균형)하면 학생의 직무 단위 항목이 오르는지.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0014_multijob.sh > logs/exp0014.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0014.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
X="--extract-module extract_v33"
log() { echo "[exp0014] $(date +%F' '%T) $*"; }

log "v3.3 라벨 대기"
while [ ! -s $V1/labels_v33_32b_train.jsonl ]; do sleep 60; done
if [ ! -d ckpt/4b-v33-mj2/merged ]; then
  wait_mem 50
  log "학습 시작 (다직무 2배)"
  python train_sft.py $X --data $V1 --labels $V1/labels_v33_32b_train.jsonl --model Qwen/Qwen3-VL-4B-Instruct \
    --out ckpt/4b-v33-mj2 --epochs 2 --upsample-multi-jobs 2 || { log "학습 실패"; exit 1; }
fi
wait_mem 50
for _ in 1 2; do
  python run_teacher.py $X --manifest $V1/manifest_eval.jsonl --out $V1/labels_v33_4b-v33-mj2_eval.jsonl \
    --model ckpt/4b-v33-mj2/merged --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "평가 실패"
done
log "전체 완료"
