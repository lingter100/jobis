#!/bin/bash
# EXP-0009: v3.2 입력(목록 정보)·규칙으로 32B 라벨 재생성 → 4B 2 epoch 재학습 → 평가 (무인 실행용).
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0009_v32.sh > logs/exp0009.log 2>&1 &
# EXP-0007 스크립트가 끝날 때까지 기다렸다가 시작한다. 단계마다 결과가 있으면 건너뛴다.
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0009.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
export CUDA_VISIBLE_DEVICES=GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
X="--extract-module extract_v32"
log() { echo "[exp0009] $(date +%F' '%T) $*"; }

while pgrep -u "$USER" -f exp0008_quant_serving.sh > /dev/null; do sleep 60; done
log "시작"

wait_for_gpu() {  # 다른 사용자가 Device0을 $1 MiB 넘게 쓰면 기다린다
  while true; do
    local mine others
    mine=$(pgrep -u "$USER" -d, -f . || true)
    others=$(nvidia-smi --query-compute-apps=gpu_uuid,pid,used_memory --format=csv,noheader,nounits \
      | awk -F', ' -v g="$CUDA_VISIBLE_DEVICES" -v m=",$mine," '$1==g && index(m, ","$2",")==0 {s+=$3} END {print s+0}')
    [ "$others" -le "$1" ] && return
    log "다른 사용자 Device0 사용 ${others}MiB, 10분 대기"; sleep 600
  done
}

gen() {  # $1 출력, $2 모델, 나머지 run_teacher 인자. 실패 건은 한 번 더 시도한다(완료 건은 건너뜀)
  local out=$1 model=$2; shift 2
  for _ in 1 2; do
    python run_teacher.py $X --out "$out" --model "$model" "$@" || log "실행 실패: $out"
  done
}

# B. v3.1로 학습한 4B 2 epoch에 v3.2 입력·프롬프트만 바꿔 평가 (입력 효과 분리)
wait_for_gpu 40960
gen $V1/labels_v32_4b-e2-v31model_eval.jsonl ckpt/4b-e2/merged \
  --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem 0.30
log "B 완료"

# T. 32B 교사 v3.2: 평가 → 학습 세트
wait_for_gpu 10240
gen $V1/labels_v32_32b_eval.jsonl Qwen/Qwen3-VL-32B-Instruct --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 8192
log "32B 평가 라벨 완료"
gen $V1/labels_v32_32b_train.jsonl Qwen/Qwen3-VL-32B-Instruct --manifest $V1/manifest_train.jsonl --batch 256 --max-tokens 8192
log "32B 학습 라벨 완료 ($(grep -c '' $V1/labels_v32_32b_train.jsonl)줄)"

# C. 4B v3.2 2 epoch 학습 → 평가
if [ ! -d ckpt/4b-v32-e2/merged ]; then
  wait_for_gpu 40960
  log "4B v3.2 학습 시작"
  python train_sft.py $X --data $V1 --labels $V1/labels_v32_32b_train.jsonl --model Qwen/Qwen3-VL-4B-Instruct \
    --out ckpt/4b-v32-e2 --epochs 2 || { log "학습 실패"; exit 1; }
fi
gen $V1/labels_v32_4b-v32-e2_eval.jsonl ckpt/4b-v32-e2/merged \
  --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem 0.30
python compare_labels.py --ref $V1/labels_v32_32b_eval.jsonl --pred $V1/labels_v32_4b-v32-e2_eval.jsonl \
  --manifest $V1/manifest_eval.jsonl > reports/compare_v32_4b-v32-e2.json && log "비교 저장: reports/compare_v32_4b-v32-e2.json"
log "전체 완료"
