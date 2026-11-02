#!/bin/bash
# EXP-0151: 정답 ×6 시드 2개의 가중치 평균(soup2-g1x6)과, 정답 ×3 시드 3개 + ×6 시드 2개를 모두 평균한 soup5를 평가한다.
# 학습 없이 평균(CPU)과 평가(GPU, --gpu-mem 0.30)만 한다. 체크포인트는 EXP-0057·EXP-0150에서 만든 것을 쓴다.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0151_8b_soup_more.sh > logs/exp0151.log 2>&1 < /dev/null &
# 다른 작업이 약 93GB를 쓰는 동안: EVAL_MEM=45 setsid nohup bash exp0151_8b_soup_more.sh >> logs/exp0151.log 2>&1 < /dev/null &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0151.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
S="--extract-module extract_v35"
log() { echo "[exp0151] $(date +%F' '%T) $*"; }

evaluate() {  # $1 태그. 끝난 행은 건너뛰므로 두 번째는 남은 행만 분석한다
  for _ in 1 2; do
    wait_mem ${EVAL_MEM:-50}  # --gpu-mem 0.30은 약 43GB. 다른 작업이 GPU를 쓰면 EVAL_MEM=45로 낮춘다
    log "$1 평가"
    python run_teacher.py --out $V1/labels_v35_$1_eval.jsonl --model ckpt/$1/merged $S \
      --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "평가 실패: $1"
  done
  log "$1 완료"
}

soup() {  # $1 태그, 나머지 병합 모델 폴더
  local tag=$1; shift
  [ -d ckpt/$tag/merged ] || { log "$tag 평균"; python soup.py --models "$@" --out ckpt/$tag/merged || { log "$tag 평균 실패"; return 1; }; }
  evaluate $tag
}

X3="ckpt/8b-g1-500/merged ckpt/8b-g1-500-s20261029/merged ckpt/8b-g1-500-s20261030/merged"
X6="ckpt/8b-g1x6-500-s20261023/merged ckpt/8b-g1x6-500-s20261029/merged"
soup 8b-g1x6-500-soup2 $X6
soup 8b-g1-mix-soup5 $X3 $X6
log "전체 완료"
