#!/bin/bash
# EXP-0012: self-consistency(여러 출력 중 서로 가장 많이 일치하는 출력 선택)로 학생·교사 정확도가 오르는지.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0012_sc.sh > logs/exp0012.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0012.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
X="--extract-module extract_v32"
SC="--n 5 --temperature 0.7 --seed 1"
log() { echo "[exp0012] $(date +%F' '%T) $*"; }

log "1) 학생 C 5회 샘플링"
wait_mem 50
python run_teacher.py $X $SC --manifest $V1/manifest_eval.jsonl --out $V1/labels_v32s5_4b-v32-e2_eval.jsonl \
  --model ckpt/4b-v32-e2/merged --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "학생 샘플링 실패"
[ -s $V1/labels_v32mbr_4b-v32-e2_eval.jsonl ] || python vote.py --labels $V1/labels_v32s5_4b-v32-e2_eval.jsonl --out $V1/labels_v32mbr_4b-v32-e2_eval.jsonl

log "2) 교사 32B 5회 샘플링 (메모리 85GiB 이상 빌 때)"
wait_mem 85
python run_teacher.py $X $SC --manifest $V1/manifest_eval.jsonl --out $V1/labels_v32s5_32b_eval.jsonl \
  --model Qwen/Qwen3-VL-32B-Instruct --batch 64 --max-tokens 8192 --gpu-mem 0.58 || log "교사 샘플링 실패"
[ -s $V1/labels_v32mbr_32b_eval.jsonl ] || python vote.py --labels $V1/labels_v32s5_32b_eval.jsonl --out $V1/labels_v32mbr_32b_eval.jsonl
log "전체 완료"
