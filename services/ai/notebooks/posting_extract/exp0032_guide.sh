#!/bin/bash
# EXP-0026: 검수 지침을 넣은 32B 교사로 학습 라벨 재생성 → 학생(4B·8B) 재학습 → 평가.
# 학생·서비스 프롬프트와 후처리는 v3.5 그대로다(extract_v35). 교사만 extract_v36t를 쓴다.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0026_guide.sh > logs/exp0026.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0026.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
T="--extract-module extract_v36t"
S="--extract-module extract_v35"
log() { echo "[exp0026] $(date +%F' '%T) $*"; }

gen() {  # $1 출력, $2 모델, 나머지 run_teacher 인자. 실패 건은 한 번 더 시도한다(완료 건은 건너뜀)
  local out=$1 model=$2; shift 2
  for _ in 1 2; do
    python run_teacher.py --out "$out" --model "$model" "$@" || log "실행 실패: $out"
  done
}

log "1) 32B 지침 교사: 평가 200건 (교사 자체 효과 확인용)"
wait_mem 125
gen $V1/labels_v36g_32b_eval.jsonl Qwen/Qwen3-VL-32B-Instruct $T --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 8192
log "2) 32B 지침 교사: 학습 세트"
wait_mem 125
gen $V1/labels_v36g_32b_train.jsonl Qwen/Qwen3-VL-32B-Instruct $T --manifest $V1/manifest_train.jsonl --batch 256 --max-tokens 8192
log "학습 라벨 $(grep -c '' $V1/labels_v36g_32b_train.jsonl)줄"

log "3) 대조군 라벨: 기존 32B v3.2 원출력에 v3.5 후처리 (GPU 없음)"
[ -s $V1/labels_v35_32b_train.jsonl ] || python relabel.py $S --labels $V1/labels_v32b_32b_train.jsonl   --manifest $V1/manifest_train.jsonl --out $V1/labels_v35_32b_train.jsonl

train_eval() {  # $1 태그, $2 기본 모델, $3 라벨 파일, 나머지 train_sft 인자
  local tag=$1 base=$2 labels=$3; shift 3
  log "${tag} 학습"
  if [ ! -d ckpt/${tag}/merged ]; then
    wait_mem 50
    python train_sft.py $S --data $V1 --labels $labels --model $base --out ckpt/${tag} --epochs 2 "$@"       || { log "${tag} 학습 실패"; return 1; }
  fi
  log "${tag} 평가"
  wait_mem 50
  gen $V1/labels_v35_${tag}_eval.jsonl ckpt/${tag}/merged $S --manifest $V1/manifest_eval.jsonl     --batch 64 --max-tokens 12288 --gpu-mem 0.30
}
# 순서: 핵심 비교(4B 지침 라벨) → 대조군(4B 기존 라벨 + v3.5 후처리) → 8B 지침 라벨
train_eval 4b-v36g-e2 Qwen/Qwen3-VL-4B-Instruct $V1/labels_v36g_32b_train.jsonl --label-prompt-version teacher-v3.6g
train_eval 4b-v35l-e2 Qwen/Qwen3-VL-4B-Instruct $V1/labels_v35_32b_train.jsonl
train_eval 8b-v36g-e2 Qwen/Qwen3-VL-8B-Instruct $V1/labels_v36g_32b_train.jsonl --label-prompt-version teacher-v3.6g
log "전체 완료"
