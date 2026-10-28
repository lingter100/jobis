#!/bin/bash
# EXP-0038: 256토큰 12층·6층 학생 증류 → 평가 후보 점수 → 로컬 변환용 묶음.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0038_cpu.sh > logs/exp0038.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1
D=data/recommend_eval
BASE=cross-encoder/mmarco-mMiniLMv2-L12-H384-v1
log() { echo "[exp0038] $(date +%F' '%T) $*"; }
for spec in mini256: mini6-256:6; do
  tag=${spec%%:*}; layers=${spec#*:}
  log "${tag} 증류 학습"
  wait_mem 30
  python train_reranker.py --candidates $D/candidates_train.jsonl --scores $D/scores_train_32b.jsonl --model $BASE \
    --max-length 256 ${layers:+--keep-layers $layers} --out ckpt/rerank-${tag} || { log "${tag} 실패"; continue; }
  python train_reranker.py --score-only --max-length 256 --model ckpt/rerank-${tag} --candidates $D/candidates.jsonl \
    --out $D/scores_s${tag}.jsonl
  tar -czf $D/rerank-${tag}.tgz -C ckpt rerank-${tag}
done
log "전체 완료"
