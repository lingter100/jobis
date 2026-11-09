#!/bin/bash
# EXP-0164(계획 당시 EXP-0157): 8B G1-500을 1 epoch(A) 또는 lr 5e-5(B)로만 바꿔 학습·평가한다. 나머지는 EXP-0051 G1-500과 같다.
# C) lr 2e-4는 2026-11-04 계획 보강으로 추가: bash exp0157_8b_less_training.sh lr2e4-s20261023
# 두 학습을 200초 간격으로 나란히 돌린다. 인자로 태그를 주면 그 조건만 돌린다(예: e1-s20261029).
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0157_8b_less_training.sh > logs/exp0157.log 2>&1 < /dev/null &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0157${1:+_$1}.lock  # 조건별 재실행을 나란히 돌릴 수 있게 인자마다 잠금
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1  # Device0만 사용
V1=data/training/posting_extract/v1
OUT=$V1/gold_tg/out500
S="--extract-module extract_v35"
log() { echo "[exp0157] $(date +%F' '%T) $*"; }

evaluate() {  # $1 태그. 끝난 행은 건너뛰므로 두 번째는 남은 행만 분석한다
  for _ in 1 2; do
    wait_mem ${EVAL_MEM:-50}  # --gpu-mem 0.30은 약 43GB
    log "$1 평가"
    python run_teacher.py --out $V1/labels_v35_$1_eval.jsonl --model ckpt/$1/merged $S \
      --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "평가 실패: $1"
  done
  log "$1 완료"
}

train() {  # $1 조건(e1|lr5e5|lr2e4), $2 시드
  local tag=8b-g1-500-$1-s$2 extra
  case $1 in e1) extra="--epochs 1" ;; lr5e5) extra="--epochs 2 --lr 5e-5" ;; lr2e4) extra="--epochs 2 --lr 2e-4" ;; *) log "알 수 없는 조건 $1"; return 1 ;; esac
  if [ ! -d ckpt/$tag/merged ]; then
    wait_mem 60
    log "$tag 학습"
    python train_sft.py $S --data $V1 --labels $OUT/base_wo_gold.jsonl $OUT/gold.jsonl $OUT/gold.jsonl $OUT/gold.jsonl \
      --model Qwen/Qwen3-VL-8B-Instruct --out ckpt/$tag $extra --seed $2 || { log "$tag 학습 실패"; return 1; }
  fi
  evaluate $tag
}

if [ $# -gt 0 ]; then
  for t in "$@"; do train ${t%-s*} ${t#*-s}; done
else
  train e1 20261023 &
  sleep 200   # 두 학습이 같은 순간 메모리를 보고 시작하지 않게 (TS-0006)
  train lr5e5 20261023 &
  wait
fi
log "전체 완료"
