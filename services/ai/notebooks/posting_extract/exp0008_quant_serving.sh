#!/bin/bash
# EXP-0008: 4B·8B 2 epoch 체크포인트의 bf16·FP8 품질과 서빙 지연·처리량 비교 (무인 실행용).
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0008_quant_serving.sh > logs/exp0008.log 2>&1 &
# 단계마다 결과가 있으면 건너뛴다. 잠금 파일로 중복 실행을 막는다.
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/exp0008.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
export CUDA_VISIBLE_DEVICES=GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0  # Device0만 사용
export HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
MEM=0.30
PORT=18431
log() { echo "[exp0008] $(date +%F' '%T) $*"; }

wait_for_gpu() {  # 다른 사용자가 Device0을 40GB 넘게 쓰면 기다린다
  while true; do
    local mine others
    mine=$(pgrep -u "$USER" -d, -f . || true)
    others=$(nvidia-smi --query-compute-apps=gpu_uuid,pid,used_memory --format=csv,noheader,nounits \
      | awk -F', ' -v g="$CUDA_VISIBLE_DEVICES" -v m=",$mine," '$1==g && index(m, ","$2",")==0 {s+=$3} END {print s+0}')
    [ "$others" -le 40960 ] && return
    log "다른 사용자 Device0 사용 ${others}MiB, 10분 대기"; sleep 600
  done
}

quality() {  # $1 태그, $2 체크포인트
  local out=$V1/labels_v3_$1-fp8_eval.jsonl
  if [ ! -s "$out" ] || [ "$(grep -c '' "$out")" -lt 200 ]; then
    wait_for_gpu; log "FP8 품질 평가: $1"
    python run_teacher.py --manifest $V1/manifest_eval.jsonl --batch 64 --max-tokens 12288 --gpu-mem $MEM \
      --quantization fp8 --out "$out" --model "$2" || { log "FP8 평가 실패: $1"; return 1; }
  fi
  python compare_labels.py --ref $V1/labels_v3_32b_eval.jsonl --pred "$out" --manifest $V1/manifest_eval.jsonl \
    > "reports/compare_$1-fp8.json" && log "비교 저장: reports/compare_$1-fp8.json"
}

serve_bench() {  # $1 태그(결과 이름), $2 체크포인트, $3 양자화(none|fp8)
  local tag=$1 out=reports/bench_$1.json slog=logs/exp0008_serve_$1.log
  [ -s "$out" ] && return
  wait_for_gpu; log "서빙 벤치마크: $tag"
  local q=(); [ "$3" = fp8 ] && q=(--quantization fp8)
  vllm serve "$2" --host 127.0.0.1 --port $PORT --max-model-len 49152 --gpu-memory-utilization $MEM \
    --limit-mm-per-prompt '{"image":16}' --allowed-local-media-path "$(realpath $V1)" --seed 0 "${q[@]}" \
    > "$slog" 2>&1 &
  local pid=$!
  for _ in $(seq 120); do curl -sf "http://127.0.0.1:$PORT/health" > /dev/null && break; sleep 5; done
  if curl -sf "http://127.0.0.1:$PORT/health" > /dev/null; then
    nvidia-smi --query-compute-apps=gpu_uuid,pid,used_memory --format=csv,noheader > "logs/exp0008_mem_$tag.txt"
    python bench_serving.py --manifest $V1/manifest_eval.jsonl --model "$2" --port $PORT --out "$out" \
      || log "벤치마크 실패: $tag"
  else
    log "서버 시작 실패: $tag ($slog 확인)"
  fi
  kill $pid; wait $pid 2>/dev/null; sleep 20
}

mkdir -p reports logs
log "시작"
quality 4b-e2 ckpt/4b-e2/merged
quality 8b-e2 ckpt/8b-e2/merged
serve_bench 4b-e2-bf16 ckpt/4b-e2/merged none
serve_bench 4b-e2-fp8 ckpt/4b-e2/merged fp8
serve_bench 8b-e2-bf16 ckpt/8b-e2/merged none
serve_bench 8b-e2-fp8 ckpt/8b-e2/merged fp8
log "전체 완료"
