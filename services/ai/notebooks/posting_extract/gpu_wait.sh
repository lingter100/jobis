# 공용 Device0의 남은 메모리가 충분할 때까지 기다린다 (EXP-0010~). source해서 쓴다.
# 사용: wait_mem 50   # 50GiB 이상 비면 진행
GPU0=GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0
# 커널을 다시 시작하면 HF_HOME이 빠져 오프라인 모델 로드가 실패한다 (TS-0006). 값이 없을 때만 채운다.
export HF_HOME=${HF_HOME:-$HOME/jobis-gpu/cache/huggingface}
GPU_START_STAMP=$HOME/jobis-gpu/logs/gpu_last_start
GPU_START_GAP=150  # 다른 작업이 시작한 뒤 메모리를 다 잡을 때까지 기다리는 시간(초)

wait_mem() {
  local need=$(( $1 * 1024 ))
  while true; do
    # 여러 작업이 같은 순간 남은 메모리를 보고 함께 시작하면 vLLM이 메모리 부족으로 실패한다 (TS-0006).
    # 확인과 시작 기록을 잠금 안에서 하고, 직전 시작 후 GPU_START_GAP초가 지나야 다시 확인한다.
    exec 8> "$GPU_START_STAMP.lock"
    flock 8
    local last=$(cat "$GPU_START_STAMP" 2>/dev/null || echo 0)
    local now=$(date +%s)
    local free=$(nvidia-smi --id=$GPU0 --query-gpu=memory.free --format=csv,noheader,nounits | tr -d ' ')
    if [ $(( now - last )) -ge $GPU_START_GAP ] && [ "${free:-0}" -ge "$need" ]; then
      echo "$now" > "$GPU_START_STAMP"
      flock -u 8; exec 8>&-
      return 0
    fi
    flock -u 8; exec 8>&-
    echo "[wait_mem] $(date +%T) 남은 ${free}MiB (필요 ${need}MiB), 직전 시작 $(( now - last ))초 전, 대기"
    sleep 60
  done
}
