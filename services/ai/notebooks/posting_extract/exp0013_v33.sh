#!/bin/bash
# EXP-0013: v3.3 후처리(제목 분류 태그 제거, 게시일 접수 시작 제거) 효과. 원출력 재계산 → 4B 재학습 → 평가.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0013_v33.sh > logs/exp0013.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0013.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
X="--extract-module extract_v33"
log() { echo "[exp0013] $(date +%F' '%T) $*"; }

log "1) 원출력에 v3.3 후처리 재적용 (GPU 없음)"
for t in 32b_train:train 32b_eval:eval 4b-v32-e2_eval:eval; do
  src=${t%%:*}; m=${t##*:}
  [ -s $V1/labels_v33_$src.jsonl ] || python relabel.py $X --labels $V1/labels_v32b_$src.jsonl \
    --manifest $V1/manifest_$m.jsonl --out $V1/labels_v33_$src.jsonl
done

log "2) 4B v3.3 2 epoch 학습"
if [ ! -d ckpt/4b-v33-e2/merged ]; then
  wait_mem 50
  python train_sft.py $X --data $V1 --labels $V1/labels_v33_32b_train.jsonl --model Qwen/Qwen3-VL-4B-Instruct \
    --out ckpt/4b-v33-e2 --epochs 2 || { log "학습 실패"; exit 1; }
fi
log "3) 평가"
wait_mem 50
for _ in 1 2; do
  python run_teacher.py $X --manifest $V1/manifest_eval.jsonl --out $V1/labels_v33_4b-v33-e2_eval.jsonl \
    --model ckpt/4b-v33-e2/merged --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "평가 실패"
done
log "전체 완료"
