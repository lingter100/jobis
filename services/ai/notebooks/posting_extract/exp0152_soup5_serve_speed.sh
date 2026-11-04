#!/bin/bash
# EXP-0152: 서비스 묶음 분석 설정(EXP-0052)으로 서비스 8B G1-500과 후보 soup5의 처리 속도·실패를 번갈아 잰다.
# 다른 작업이 GPU를 함께 쓰는 상태라, 두 모델을 A B A B 순서로 두 번씩 돌려 시간 변화의 영향을 줄인다.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0152_soup5_serve_speed.sh > logs/exp0152.log 2>&1 < /dev/null &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0152.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1  # Device0만 사용
V1=data/training/posting_extract/v1
OUT=data/serving/exp0152
mkdir -p $OUT
log() { echo "[exp0152] $(date +%F' '%T) $*"; }

run() {  # $1 모델, $2 출력
  python run_teacher.py --extract-module extract_v35 --manifest $V1/manifest_eval.jsonl --out $2 \
    --model $1 --batch 64 --max-tokens 12288 --gpu-mem 0.25
}

measure() {  # $1 태그, $2 모델, $3 반복 번호
  local tag=$1 model=$2 out=$OUT/$1_r$3.jsonl
  wait_mem ${EVAL_MEM:-40}  # --gpu-mem 0.25는 약 36GB
  rm -f $out
  log "$tag r$3 측정 시작"
  ( while true; do nvidia-smi --id=$GPU0 --query-gpu=memory.used,utilization.gpu --format=csv,noheader,nounits; sleep 5; done ) > $OUT/$1_r$3_gpu.csv &
  local mon=$!
  local t0=$(date +%s.%N)
  run $model $out
  local rc=$?
  local t1=$(date +%s.%N)
  kill $mon
  python - "$out" "$t0" "$t1" "$rc" "$OUT/$1_r$3_gpu.csv" <<'PY'
import json, sys
out, t0, t1, rc, gpu = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), sys.argv[4], sys.argv[5]
rows = [json.loads(l) for l in open(out) if l.strip()]
sec = t1 - t0
fail = sum(r.get("status") != "ok" for r in rows)
length = sum(r.get("finish_reason") == "length" for r in rows)
tokens = sum(r.get("output_tokens") or 0 for r in rows)
g = [l.strip().split(",") for l in open(gpu) if l.strip()]
peak = max(int(x[0]) for x in g) if g else 0
util = sum(int(x[1]) for x in g) / len(g) if g else 0
print(f"[exp0152] 결과 rc={rc} 행 {len(rows)} {sec:.1f}초 건당 {sec / max(len(rows), 1):.3f}초 "
      f"13533건 환산 {sec / max(len(rows), 1) * 13533 / 3600:.2f}시간 출력 토큰 {tokens} 길이 한도 {length} 실패 {fail} "
      f"Device0 최대 {peak}MiB 평균 사용률 {util:.0f}%", flush=True)
PY
}

SERVE=ckpt/8b-g1-500/merged
SOUP5=ckpt/8b-g1-mix-soup5/merged
wait_mem ${EVAL_MEM:-40}
rm -f $OUT/warm.jsonl
log "예열"
run $SERVE $OUT/warm.jsonl > /dev/null 2>&1 || log "예열 실패"
for r in 1 2; do
  measure serve $SERVE $r
  measure soup5 $SOUP5 $r
done
log "전체 완료"
