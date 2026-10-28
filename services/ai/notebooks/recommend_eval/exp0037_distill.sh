#!/bin/bash
# EXP-0037: 학습 후보 32B 교사 점수 → 학생 리랭커 2종 학습 → 평가 후보(페르소나 12명) 점수 (학습 전·후).
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0037_distill.sh > logs/exp0037.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1
D=data/recommend_eval
log() { echo "[exp0037] $(date +%F' '%T) $*"; }

log "1) 교사 32B 점수 (학습 후보 $(grep -c '' $D/candidates_train.jsonl)개)"
if [ ! -s $D/scores_train_32b.jsonl ]; then
  wait_mem 125
  python rerank_llm.py --candidates $D/candidates_train.jsonl --model Qwen/Qwen3-VL-32B-Instruct \
    --out $D/scores_train_32b.jsonl --gpu-mem 0.85 || { log "교사 실패"; exit 1; }
fi
for m in mini:cross-encoder/mmarco-mMiniLMv2-L12-H384-v1 bge:BAAI/bge-reranker-v2-m3; do
  tag=${m%%:*}; base=${m#*:}
  log "2) Z-${tag} 학습 전 점수"
  wait_mem 30
  python train_reranker.py --score-only --model $base --candidates $D/candidates.jsonl --out $D/scores_z${tag}.jsonl
  log "3) S-${tag} 증류 학습"
  wait_mem 40
  python train_reranker.py --candidates $D/candidates_train.jsonl --scores $D/scores_train_32b.jsonl --model $base \
    --out ckpt/rerank-${tag} || { log "S-${tag} 학습 실패"; continue; }
  log "4) S-${tag} 평가 후보 점수"
  python train_reranker.py --score-only --model ckpt/rerank-${tag} --candidates $D/candidates.jsonl --out $D/scores_s${tag}.jsonl
done
log "전체 완료"
