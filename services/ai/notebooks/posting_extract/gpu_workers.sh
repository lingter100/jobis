#!/bin/bash
# GPU 상시 작업자 실행·중지·상태 (S15P31B103-331·332, ADR-0147·0148).
#   cd ~/jobis-gpu && bash gpu_workers.sh start|stop|restart|status [analysis|nl|all]
# - analysis: 매일 새 공고 분석(daily_analysis_worker.py). 30분마다 대기 공고를 확인하고, 있을 때만 모델을 띄웠다 내린다.
# - nl: 자연어 추천 질의 해석(nl_query_worker.py). 8B 기본 모델이 Device0에 상주한다(gpu-mem 0.22, 약 31GB).
# 준비(한 번): 토큰은 python worker_token.py analysis|nl 로 만든다. 원문은 ~/.jobis-workers/*.token(0600)에만 있고
#   출력된 해시 한 줄을 서버 관리자가 개발 AI 비밀 설정에 넣는다. 터널 포트 등 비밀이 아닌 값은 ~/.jobis-workers/env 에 둔다:
#     ANALYSIS_WORKER_CONNECT_PORT=30443
#     NL_WORKER_CONNECT_PORT=30443
#     NL_WORKER_GPU_MEM=0.35                               # 8B가 쓰는 GPU 메모리 비율(EXP-0174)
#     NL_WORKER_RERANKER=~/jobis-gpu/ckpt/rerank-bge-f     # AI 정밀 추천의 순위를 증류 리랭커가 매긴다(ADR-0158). 비우면 8B가 매긴다
#   NL_WORKER_RERANKER는 실수 점수를 받는 서버(EXP-0177 이후)를 먼저 배포한 뒤에 넣는다.
# JupyterHub 서버가 내려가면 작업자도 함께 끝난다. 서버를 다시 켠 뒤 start 를 다시 실행한다(실행 중이면 건너뛴다).
set -uo pipefail
cd ~/jobis-gpu
STATE=${JOBIS_WORKER_HOME:-$HOME/.jobis-workers}
GPU0=GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0  # 배정 Device0만 쓴다
mkdir -p logs "$STATE" && chmod 700 "$STATE"
if [ -f "$STATE/env" ]; then set -a; . "$STATE/env"; set +a; fi
export HF_HOME=${HF_HOME:-$HOME/jobis-gpu/cache/huggingface}

command_of() {
  case $1 in
    analysis) echo "python daily_analysis_worker.py" ;;
    nl) echo "python nl_query_worker.py" ;;
    *) return 1 ;;
  esac
}

alive() { [ -f "$STATE/$1.pid" ] && kill -0 "$(cat "$STATE/$1.pid")" 2>/dev/null; }

port_of() {
  case $1 in analysis) echo "${ANALYSIS_WORKER_CONNECT_PORT:-}" ;; nl) echo "${NL_WORKER_CONNECT_PORT:-}" ;; esac
}

start() {
  local name=$1 cmd
  cmd=$(command_of "$name") || { echo "알 수 없는 작업자: $name"; return 1; }
  if alive "$name"; then echo "$name: 이미 실행 중 (pid $(cat "$STATE/$name.pid"))"; return 0; fi
  if [ ! -s "$STATE/$name.token" ]; then echo "$name: 토큰 없음 — python worker_token.py $name"; return 1; fi
  # shellcheck disable=SC1091
  source envs/vllm/bin/activate
  CUDA_VISIBLE_DEVICES=$GPU0 CUDA_DEVICE_ORDER=PCI_BUS_ID HF_HUB_OFFLINE=1 \
    setsid nohup $cmd >> "logs/worker_$name.log" 2>&1 < /dev/null &
  echo $! > "$STATE/$name.pid"
  echo "$name: 시작 (pid $!, 로그 logs/worker_$name.log)"
}

stop() {
  local name=$1
  if ! alive "$name"; then echo "$name: 실행 중 아님"; rm -f "$STATE/$name.pid"; return 0; fi
  local pid; pid=$(cat "$STATE/$name.pid")
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid"  # setsid로 띄운 프로세스 그룹(모델 하위 프로세스 포함)
  for _ in $(seq 30); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  kill -0 "$pid" 2>/dev/null && kill -KILL -- "-$pid" 2>/dev/null
  rm -f "$STATE/$name.pid"
  echo "$name: 중지"
}

status() {
  local name=$1 port
  port=$(port_of "$name")
  if alive "$name"; then echo "$name: 실행 중 (pid $(cat "$STATE/$name.pid"))"; else echo "$name: 중지됨"; fi
  [ -s "$STATE/$name.token" ] && echo "  토큰 파일 있음" || echo "  토큰 파일 없음"
  if [ -n "$port" ]; then
    # grep -q는 먼저 끝나 pipefail에서 ss의 SIGPIPE가 실패로 잡혀 열린 터널을 닫힘으로 보일 수 있다(EXP-0166)
    if ss -ltn 2>/dev/null | grep "127.0.0.1:$port " >/dev/null; then
      echo "  터널 127.0.0.1:$port 열림"
    else
      echo "  터널 127.0.0.1:$port 닫힘"
    fi
  fi
  [ -f "logs/worker_$name.log" ] && tail -n 3 "logs/worker_$name.log" | sed 's/^/  /'
}

action=${1:-status}
targets=${2:-all}
[ "$targets" = all ] && targets="analysis nl"
for name in $targets; do
  case $action in
    start) start "$name" ;;
    stop) stop "$name" ;;
    restart) stop "$name"; start "$name" ;;
    status) status "$name" ;;
    *) echo "사용: bash gpu_workers.sh start|stop|restart|status [analysis|nl|all]"; exit 2 ;;
  esac
done
