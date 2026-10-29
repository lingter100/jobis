#!/bin/bash
# 서비스 제공용 묶음 분석: 진행 중 공고 전체를 서비스 모델(8B G1-500 + v3.5 후처리, ADR-0074)로 분석한다.
# 사용: cd ~/jobis-gpu && setsid nohup bash serve_batch.sh 20261026 > logs/serve_20261026.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
TODAY=${1:?YYYYMMDD}
exec 9> logs/serve_batch.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1
OUT=data/serving/posting_extract/$TODAY
MODEL=${SERVE_MODEL:-ckpt/8b-g1-500/merged}  # ADR-0074 (이전: ckpt/4b-v32-e2/merged)
EXTRACT=${SERVE_EXTRACT:-extract_v35}  # 후처리 v3.5 (EXP-0021)
log() { echo "[serve] $(date +%F' '%T) $*"; }

log "1) 입력 만들기"
[ -s $OUT/manifest_serving.jsonl ] || python build_serving_manifest.py --data data --out $OUT --today $TODAY || { log "입력 실패"; exit 1; }
log "2) 분석 ($MODEL, $EXTRACT)"
for _ in 1 2 3; do
  wait_mem 40
  python run_teacher.py --extract-module $EXTRACT --manifest $OUT/manifest_serving.jsonl --out $OUT/labels_serving.jsonl \
    --model $MODEL --batch 64 --max-tokens 12288 --gpu-mem 0.25 && break
  log "분석 중단, 이어서 다시 시도"
  sleep 300
done
log "전체 완료"
