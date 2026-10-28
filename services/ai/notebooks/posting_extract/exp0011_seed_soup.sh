#!/bin/bash
# EXP-0011: 시드 분산, 가중치 평균(Model Soup), LoRA 설정(rank·학습률) 비교.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0011_seed_soup.sh > logs/exp0011.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0011.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
X="--extract-module extract_v32"
L=$V1/labels_v32b_32b_train.jsonl
log() { echo "[exp0011] $(date +%F' '%T) $*"; }

evaluate() {  # $1 모델 폴더, $2 출력 태그
  wait_mem 50
  for _ in 1 2; do
    python run_teacher.py $X --manifest $V1/manifest_eval.jsonl --out "$V1/labels_$2_eval.jsonl" \
      --model "$1" --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "평가 실패 $2"
  done
}
train() {  # $1 출력 폴더, 나머지 train_sft 인자
  local out=$1; shift
  [ -d "$out/merged" ] && return
  wait_mem 50
  python train_sft.py $X --data $V1 --labels $L --model Qwen/Qwen3-VL-4B-Instruct --out "$out" --epochs 2 "$@" \
    || { log "학습 실패 $out"; return 1; }
}

log "1) C 시드 2 학습"
train ckpt/4b-v32-e2-s2 --seed 2 && evaluate ckpt/4b-v32-e2-s2/merged v32b_4b-v32-e2-s2
log "2) 가중치 평균 (C + C 시드 2)"
[ -d ckpt/4b-v32-soup2/merged ] || python soup.py --models ckpt/4b-v32-e2/merged ckpt/4b-v32-e2-s2/merged --out ckpt/4b-v32-soup2/merged
evaluate ckpt/4b-v32-soup2/merged v32b_4b-v32-soup2
log "3) LoRA rank 64, 학습률 2e-4"
train ckpt/4b-v32-r64 --rank 64 --lr 2e-4 && evaluate ckpt/4b-v32-r64/merged v32b_4b-v32-r64
log "4) 3 epoch"
train ckpt/4b-v32-e3 --epochs 3 && evaluate ckpt/4b-v32-e3/merged v32b_4b-v32-e3
log "전체 완료"
