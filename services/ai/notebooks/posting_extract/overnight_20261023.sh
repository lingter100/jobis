#!/bin/bash
# 2026-10-23 밤 무인 실험 (EXP-0004·0005·0006). Device0 하나에서 두 줄(lane)을 동시에 돌린다.
# 사용: cd ~/jobis-gpu && setsid nohup bash overnight_20261023.sh > logs/overnight_20261023.log 2>&1 &
# 단계마다 결과가 있으면 건너뛰므로 다시 실행하면 이어서 한다. 같은 스크립트가 이미 돌고 있으면 바로 끝난다.
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/overnight_20261023.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
export CUDA_VISIBLE_DEVICES=GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0  # Device0만 사용
V1=data/training/posting_extract/v1
SUB=$V1/subsets
TRAIN=$V1/labels_v3_32b_train.jsonl
# 두 줄이 GPU를 나눠 쓰므로 평가 vLLM 메모리 비율을 0.30으로 낮춘다 (기존 평가는 0.85, EXP-0004 대조 평가로 차이를 잰다)
EVAL="--manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem 0.30"
log() { echo "[overnight] $(date +%F' '%T) $*"; }

make_subsets() {  # 학습 라벨 2,804줄을 시드 고정으로 섞어 앞에서 자른다 (500 ⊂ 1000 ⊂ 2000), 출처 하나 뺀 묶음
  mkdir -p $SUB
  [ -s $SUB/n2000.jsonl ] && return
  python - "$TRAIN" "$V1/manifest_train.jsonl" "$SUB" <<'EOF'
import json, random, sys
from pathlib import Path
train, manifest, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
lines = [l for l in train.read_text(encoding="utf-8").split("\n") if l.strip()]
random.Random(20261023).shuffle(lines)
for n in (500, 1000, 2000):
    (out / f"n{n}.jsonl").write_text("\n".join(lines[:n]) + "\n", encoding="utf-8")
bucket = {}
for l in manifest.read_text(encoding="utf-8").split("\n"):
    if l.strip():
        it = json.loads(l)
        bucket[it["id"]] = it["bucket"]
for src in ("group", "rallit"):
    keep = [l for l in lines if bucket.get(json.loads(l)["id"]) != src]
    (out / f"loso_{src}.jsonl").write_text("\n".join(keep) + "\n", encoding="utf-8")
    print(f"[subsets] loso_{src}: {len(keep)}줄")
print("[subsets] n500/n1000/n2000 생성")
EOF
}

evaluate() {  # $1 태그, $2 모델 경로
  local out=$V1/labels_v3_$1_eval.jsonl
  if [ ! -s "$out" ] || [ "$(grep -c '' "$out")" -lt 200 ]; then
    log "평가 실행: $1"
    python run_teacher.py $EVAL --out "$out" --model "$2" || { log "평가 실패: $1"; return 1; }
  fi
  python compare_labels.py --ref $V1/labels_v3_32b_eval.jsonl --pred "$out" --manifest $V1/manifest_eval.jsonl \
    > "reports/compare_$1.json" && log "비교 저장: reports/compare_$1.json"
}

train() {  # $1 태그, $2 모델 이름, $3 라벨 파일, $4 epoch
  if [ ! -d "ckpt/$1/merged" ]; then
    log "학습 시작: $1 ($2, $3, epoch $4)"
    python train_sft.py --data $V1 --labels "$3" --model "$2" --out "ckpt/$1" --epochs "$4" \
      || { log "학습 실패: $1"; return 1; }
  fi
  evaluate "$1" "ckpt/$1/merged"
}

lane1() {  # EXP-0004: epoch 2 비교와 평가 설정 대조
  train 4b-e2 Qwen/Qwen3-VL-4B-Instruct $TRAIN 2
  evaluate 4b-sft-mem030 ckpt/4b/merged   # 기존 4B(1 epoch)를 0.30 설정으로 다시 평가
  train 8b-e2 Qwen/Qwen3-VL-8B-Instruct $TRAIN 2
  log "lane1 완료"
}

lane2() {  # EXP-0005 학습 곡선, EXP-0006 출처 제외, EXP-0004 2B
  for n in 500 1000 2000; do train "4b-n$n" Qwen/Qwen3-VL-4B-Instruct "$SUB/n$n.jsonl" 1; done
  for src in group rallit; do train "4b-loso-$src" Qwen/Qwen3-VL-4B-Instruct "$SUB/loso_$src.jsonl" 1; done
  train 2b-e2 Qwen/Qwen3-VL-2B-Instruct $TRAIN 2
  log "lane2 완료"
}

mkdir -p reports ckpt
log "시작"
make_subsets
lane1 > logs/overnight_lane1.log 2>&1 &
sleep 300  # 두 줄의 모델 적재가 겹치지 않게 시작을 늦춘다
lane2 > logs/overnight_lane2.log 2>&1 &
wait
log "전체 완료"
