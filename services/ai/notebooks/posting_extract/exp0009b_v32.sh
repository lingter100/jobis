#!/bin/bash
# EXP-0009 후반부 (지원 주소 후처리 보정 반영). exp0009_v32.sh의 32B 학습 라벨 생성이 끝나면 이어서 실행한다.
# 원출력은 그대로 두고 보정된 후처리로 라벨만 다시 계산(relabel.py)한 뒤 4B 2 epoch를 학습·평가한다.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0009b_v32.sh > logs/exp0009b.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0009b.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
export CUDA_VISIBLE_DEVICES=GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
X="--extract-module extract_v32"
log() { echo "[exp0009b] $(date +%F' '%T) $*"; }

log "32B 학습 라벨 생성 종료 대기"
while pgrep -u "$USER" -f "run_teacher.py .*labels_v32_32b_train" > /dev/null; do sleep 60; done
# 실패 건 1회 재시도 (완료 건은 건너뜀)
python run_teacher.py $X --manifest $V1/manifest_train.jsonl --out $V1/labels_v32_32b_train.jsonl \
  --model Qwen/Qwen3-VL-32B-Instruct --batch 256 --max-tokens 8192 || log "재시도 실패"
log "32B 학습 라벨 $(grep -c '' $V1/labels_v32_32b_train.jsonl)줄"

relabel() {  # $1 원본 태그, $2 manifest
  [ -s "$V1/labels_v32b_$1.jsonl" ] && return
  python relabel.py $X --labels "$V1/labels_v32_$1.jsonl" --manifest "$2" --out "$V1/labels_v32b_$1.jsonl"
}
relabel 32b_train $V1/manifest_train.jsonl
relabel 32b_eval $V1/manifest_eval.jsonl
relabel 4b-e2-v31model_eval $V1/manifest_eval.jsonl
log "후처리 보정 라벨 완료"

if [ ! -d ckpt/4b-v32-e2/merged ]; then
  log "4B v3.2 학습 시작"
  python train_sft.py $X --data $V1 --labels $V1/labels_v32b_32b_train.jsonl --model Qwen/Qwen3-VL-4B-Instruct \
    --out ckpt/4b-v32-e2 --epochs 2 || { log "학습 실패"; exit 1; }
fi
for _ in 1 2; do
  python run_teacher.py $X --manifest $V1/manifest_eval.jsonl --out $V1/labels_v32b_4b-v32-e2_eval.jsonl \
    --model ckpt/4b-v32-e2/merged --batch 64 --max-tokens 12288 --gpu-mem 0.30 || log "평가 실패"
done
python compare_labels.py --ref $V1/labels_v32b_32b_eval.jsonl --pred $V1/labels_v32b_4b-v32-e2_eval.jsonl \
  --manifest $V1/manifest_eval.jsonl > reports/compare_v32b_4b-v32-e2.json && log "비교 저장: reports/compare_v32b_4b-v32-e2.json"
log "전체 완료"
