#!/bin/bash
# EXP-0027: 학습 세트 공고 200건 검수 정답으로 교사 라벨을 고쳐 4B를 학습한다(섞어 학습 G1, 이어 학습 G2).
# EXP-0026이 32B 라벨 생성을 끝내고 4B 학습에 들어간 뒤 시작한다(32B가 GPU를 우선 쓴다).
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0027_gold.sh > logs/exp0027.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0027.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
G=$V1/gold_tg
S="--extract-module extract_v35"
log() { echo "[exp0027] $(date +%F' '%T) $*"; }

log "0) EXP-0026 4B 학습 시작까지 대기"
until grep -q "4b-v36g-e2 학습" logs/exp0026.log 2>/dev/null && [ -s $V1/labels_v35_32b_train.jsonl ]; do sleep 120; done

log "1) 정답으로 고친 라벨 (기준: 기존 32B 라벨 + v3.5 후처리 = EXP-0026 대조군과 같은 라벨)"
[ -s $G/out/gold.jsonl ] || python make_gold_train.py --gold $G/gold_tg_200.jsonl --base $V1/labels_v35_32b_train.jsonl \
  --manifest $V1/manifest_train.jsonl --out $G/out || { log "라벨 만들기 실패"; exit 1; }

gen() {
  local out=$1 model=$2; shift 2
  for _ in 1 2; do
    python run_teacher.py --out "$out" --model "$model" "$@" || log "실행 실패: $out"
  done
}
evaluate() {  # $1 태그
  wait_mem 50
  gen $V1/labels_v35_$1_eval.jsonl ckpt/$1/merged $S --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem 0.30
}

log "2) G2: 서비스 후보 C에서 정답 200건만 이어 학습 (lr 5e-5, 3 epoch)"
if [ ! -d ckpt/4b-g2/merged ]; then
  wait_mem 50
  python train_sft.py $S --data $V1 --labels $G/out/gold.jsonl --model ckpt/4b-v32-e2/merged --out ckpt/4b-g2 \
    --epochs 3 --lr 5e-5 || log "G2 학습 실패"
fi
[ -d ckpt/4b-g2/merged ] && evaluate 4b-g2

log "3) G1: 교사 라벨(정답 공고 제외) + 정답 200건 3배로 처음부터 학습 (나머지는 대조군과 같음)"
if [ ! -d ckpt/4b-g1-e2/merged ]; then
  wait_mem 50
  python train_sft.py $S --data $V1 --labels $G/out/base_wo_gold.jsonl $G/out/gold.jsonl $G/out/gold.jsonl $G/out/gold.jsonl \
    --model Qwen/Qwen3-VL-4B-Instruct --out ckpt/4b-g1-e2 --epochs 2 || log "G1 학습 실패"
fi
[ -d ckpt/4b-g1-e2/merged ] && evaluate 4b-g1-e2
log "전체 완료"
