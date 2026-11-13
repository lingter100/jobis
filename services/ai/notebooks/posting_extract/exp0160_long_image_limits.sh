#!/bin/bash
# EXP-0162: 긴 이미지 공고에서 타일 40장·출력 24,576토큰으로 늘린 서비스 8B 분석과 정답 120건 회귀를 돌린다.
# 모델·프롬프트·후처리(v3.5 저장, 채점 때 v3.7 재처리)·배치·메모리 비율은 기존 서비스 평가와 같다.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0160_long_image_limits.sh <긴 공고 manifest> > logs/exp0160.log 2>&1 < /dev/null &
#   긴 공고 manifest의 타일은 manifest와 같은 폴더 기준 상대 경로여야 한다(run_teacher.py 규칙).
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0160.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1  # Device0만 사용
LONG=${1:?긴 공고 manifest 경로}
V1=data/training/posting_extract/v1
MODEL=ckpt/8b-g1-500/merged
LIMITS="--max-images 40 --max-tokens 24576 --max-model-len 98304"
log() { echo "[exp0160] $(date +%F' '%T) $*"; }

run() {  # $1 manifest, $2 출력. 끝난 행은 건너뛰므로 두 번째는 남은 행만 분석한다
  for _ in 1 2; do
    wait_mem ${EVAL_MEM:-50}  # --gpu-mem 0.30은 약 43GB
    log "분석 $2"
    python run_teacher.py --extract-module extract_v35 --manifest $1 --out $2 --model $MODEL \
      --batch 64 --gpu-mem 0.30 $LIMITS || log "분석 실패: $2"
  done
}

run "$LONG" "$(dirname "$LONG")/labels_exp0160.jsonl"
run $V1/manifest_eval.jsonl $V1/labels_v35_8b-g1-500-exp0160_eval.jsonl
log "전체 완료"
