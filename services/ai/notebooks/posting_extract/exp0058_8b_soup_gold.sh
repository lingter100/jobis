#!/bin/bash
# EXP-0080: 8B G1-500 시드 3개의 가중치 평균(soup)과, 정답 500건을 6번 넣은 학습(시드 2개)을 평가한다.
# 나머지 설정은 EXP-0051 G1-500과 같다.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0058_8b_soup_gold.sh > logs/exp0058.log 2>&1 &
# 시드만 다시: setsid nohup bash exp0058_8b_soup_gold.sh 20261029 > logs/exp0058_s20261029.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0058.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
OUT=$V1/gold_tg/out500
S="--extract-module extract_v35"
log() { echo "[exp0058] $(date +%F' '%T) $*"; }

evaluate() {  # $1 태그. 끝난 행은 건너뛰므로 두 번째는 남은 행만 분석한다
  for _ in 1 2; do
    wait_mem 50
    log "$1 평가"
    python run_teacher.py --out $V1/labels_v35_$1_eval.jsonl --model ckpt/$1/merged $S \
      --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "평가 실패: $1"
  done
  log "$1 완료"
}

gold6() {  # $1 시드
  local tag=8b-g1x6-500-s$1
  if [ ! -d ckpt/$tag/merged ]; then
    wait_mem 60
    log "$tag 학습"
    python train_sft.py $S --data $V1 --labels $OUT/base_wo_gold.jsonl \
      $OUT/gold.jsonl $OUT/gold.jsonl $OUT/gold.jsonl $OUT/gold.jsonl $OUT/gold.jsonl $OUT/gold.jsonl \
      --model Qwen/Qwen3-VL-8B-Instruct --out ckpt/$tag --epochs 2 --seed $1 || { log "$tag 학습 실패"; return 1; }
  fi
  evaluate $tag
}

if [ $# -gt 0 ]; then  # 중단된 시드만 다시: bash exp0058_8b_soup_gold.sh 20261029
  for s in "$@"; do gold6 $s; done
  log "전체 완료"
  exit 0
fi

gold6 20261023 &
sleep 200   # 두 학습이 같은 순간 메모리를 보고 시작하지 않게 (TS-0006)
gold6 20261029 &
sleep 200
log "A) 시드 3개 가중치 평균"
[ -d ckpt/8b-g1-500-soup3/merged ] || python soup.py --models ckpt/8b-g1-500/merged ckpt/8b-g1-500-s20261029/merged \
  ckpt/8b-g1-500-s20261030/merged --out ckpt/8b-g1-500-soup3/merged || log "soup 실패"
[ -d ckpt/8b-g1-500-soup3/merged ] && evaluate 8b-g1-500-soup3
wait
log "전체 완료"
