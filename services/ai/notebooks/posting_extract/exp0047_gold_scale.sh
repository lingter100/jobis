#!/bin/bash
# EXP-0047: 학습용 정답 200 → 500건 확대와 8B 학습. 나머지 설정은 EXP-0033 G1과 같다.
# A) 기존 정답 200건으로 8B G1-200 (바로 시작)
# B) 정답 500건(gold_tg_500.jsonl이 올라오면)으로 4B·8B G1-500을 나란히 학습
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0047_gold_scale.sh > logs/exp0047.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0047.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
G=$V1/gold_tg
S="--extract-module extract_v35"
log() { echo "[exp0047] $(date +%F' '%T) $*"; }

gen() {
  local out=$1 model=$2; shift 2
  for _ in 1 2; do
    python run_teacher.py --out "$out" --model "$model" "$@" || log "실행 실패: $out"
  done
}
g1() {  # $1 태그, $2 기본 모델, $3 정답 라벨 폴더
  local tag=$1 base=$2 out=$3
  if [ ! -d ckpt/$tag/merged ]; then
    wait_mem 60
    log "$tag 학습"
    python train_sft.py $S --data $V1 --labels $out/base_wo_gold.jsonl $out/gold.jsonl $out/gold.jsonl $out/gold.jsonl \
      --model $base --out ckpt/$tag --epochs 2 || { log "$tag 학습 실패"; return 1; }
  fi
  wait_mem 50
  log "$tag 평가"
  gen $V1/labels_v35_${tag}_eval.jsonl ckpt/$tag/merged $S --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem 0.30
  log "$tag 완료"
}

log "A) 8B G1-200"
g1 8b-g1-e2 Qwen/Qwen3-VL-8B-Instruct $G/out

log "B) 정답 500건 대기"
until [ -s $G/gold_tg_500.jsonl ]; do sleep 120; done
[ -s $G/out500/gold.jsonl ] || python make_gold_train.py --gold $G/gold_tg_500.jsonl --base $V1/labels_v35_32b_train.jsonl \
  --manifest $V1/manifest_train.jsonl --out $G/out500 || { log "500건 라벨 만들기 실패"; exit 1; }
g1 4b-g1-500 Qwen/Qwen3-VL-4B-Instruct $G/out500 &
sleep 200   # 두 학습이 같은 순간 메모리를 보고 시작하지 않게 (TS-0006)
g1 8b-g1-500 Qwen/Qwen3-VL-8B-Instruct $G/out500 &
wait
log "전체 완료"
