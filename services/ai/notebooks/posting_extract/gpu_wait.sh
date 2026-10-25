# 공용 Device0의 남은 메모리가 충분할 때까지 기다린다 (EXP-0010~). source해서 쓴다.
# 사용: wait_mem 50   # 50GiB 이상 비면 진행
GPU0=GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0
wait_mem() {
  local need=$(( $1 * 1024 ))
  while true; do
    local free=$(nvidia-smi --id=$GPU0 --query-gpu=memory.free --format=csv,noheader,nounits | tr -d ' ')
    [ "${free:-0}" -ge "$need" ] && return 0
    echo "[wait_mem] $(date +%T) 남은 ${free}MiB < 필요 ${need}MiB, 대기"
    sleep 120
  done
}
