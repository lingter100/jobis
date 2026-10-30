#!/bin/bash
# EXP-0057: 8B G1-500을 시드만 바꿔 두 번 더 학습·평가해 시드 분산을 잰다. 나머지 설정은 EXP-0051 G1-500과 같다.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0057_8b_seed.sh > logs/exp0057.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0057.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
OUT=$V1/gold_tg/out500
S="--extract-module extract_v35"
log() { echo "[exp0057] $(date +%F' '%T) $*"; }

run() {  # $1 시드
  local tag=8b-g1-500-s$1
  if [ ! -d ckpt/$tag/merged ]; then
    wait_mem 60
    log "$tag 학습"
    python train_sft.py $S --data $V1 --labels $OUT/base_wo_gold.jsonl $OUT/gold.jsonl $OUT/gold.jsonl $OUT/gold.jsonl \
      --model Qwen/Qwen3-VL-8B-Instruct --out ckpt/$tag --epochs 2 --seed $1 || { log "$tag 학습 실패"; return 1; }
  fi
  for _ in 1 2; do  # 끝난 행은 건너뛰므로 두 번째는 남은 행만 분석한다
    wait_mem 50
    log "$tag 평가"
    python run_teacher.py --out $V1/labels_v35_${tag}_eval.jsonl --model ckpt/$tag/merged $S \
      --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "평가 실패: $tag"
  done
  log "$tag 완료"
}

run 20261029 &
sleep 200   # 두 학습이 같은 순간 메모리를 보고 시작하지 않게 (TS-0006)
run 20261030 &
wait
log "전체 완료"
