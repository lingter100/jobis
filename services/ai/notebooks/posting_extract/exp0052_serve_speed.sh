#!/bin/bash
# EXP-0052: 서비스 묶음 분석 설정으로 C·4B G1-500·8B G1-500의 처리 속도와 GPU 메모리를 잰다.
# 모델마다 예열 1회 뒤 같은 설정으로 한 번 더 돌린 실행을 잰다. 세 모델은 차례로 하나씩 돌린다.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0052_serve_speed.sh > logs/exp0052.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0052.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1  # Device0만 사용
V1=data/training/posting_extract/v1
OUT=data/serving/exp0052
mkdir -p $OUT
log() { echo "[exp0052] $(date +%F' '%T) $*"; }

run() {  # $1 태그, $2 모델, $3 출력
  python run_teacher.py --extract-module extract_v35 --manifest $V1/manifest_eval.jsonl --out $3 \
    --model $2 --batch 64 --max-tokens 12288 --gpu-mem 0.25
}

for spec in "C:ckpt/4b-v32-e2/merged" "4b-g1-500:ckpt/4b-g1-500/merged" "8b-g1-500:ckpt/8b-g1-500/merged"; do
  tag=${spec%%:*}; model=${spec#*:}
  # 속도 비교를 위해 다른 작업이 대부분 끝나 Device0이 거의 비었을 때 시작한다
  wait_mem 100
  log "$tag 예열"
  rm -f $OUT/${tag}_warm.jsonl $OUT/${tag}_speed.jsonl
  run $tag $model $OUT/${tag}_warm.jsonl || { log "$tag 예열 실패"; continue; }
  log "$tag 측정 시작"
  ( while true; do nvidia-smi --id=$GPU0 --query-gpu=memory.used,utilization.gpu --format=csv,noheader,nounits; sleep 5; done ) > $OUT/${tag}_gpu.csv &
  mon=$!
  t0=$(date +%s.%N)
  run $tag $model $OUT/${tag}_speed.jsonl
  rc=$?
  t1=$(date +%s.%N)
  kill $mon
  sec=$(python -c "print(round($t1-$t0,1))")
  peak=$(sort -t, -k1 -n $OUT/${tag}_gpu.csv | tail -1 | cut -d, -f1)
  util=$(awk -F, '{s+=$2;n++} END {printf "%.0f", s/n}' $OUT/${tag}_gpu.csv)
  fail=$(python -c "import json;print(sum(json.loads(l).get('status')!='ok' for l in open('$OUT/${tag}_speed.jsonl') if l.strip()))")
  log "$tag 측정 끝 rc=$rc 200건 ${sec}초 건당 $(python -c "print(round($sec/200,3))")초 13533건 환산 $(python -c "print(round($sec/200*13533/3600,2))")시간 최대메모리 ${peak}MiB 평균사용률 ${util}% 실패 $fail"
done
log "전체 완료"
