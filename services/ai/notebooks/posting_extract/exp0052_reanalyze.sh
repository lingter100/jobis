#!/bin/bash
# EXP-0052 B): 속도 측정(exp0052_serve_speed.sh)이 끝나면 미리 정한 기준으로 모델을 고르고,
# 2026-10-26 서비스 입력(13,533건)을 같은 설정으로 다시 분석한다. 모델만 바꿔 추천 영향을 비교하기 위해서다.
# 기준: 8B G1-500의 13,533건 환산 시간이 6시간 이하이고 형식 실패가 C보다 많지 않으면 8B, 아니면 4B G1-500.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0052_reanalyze.sh > logs/exp0052_reanalyze.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
exec 8> logs/exp0052_reanalyze.lock
flock -n 8 || { echo "이미 실행 중"; exit 1; }
log() { echo "[exp0052b] $(date +%F' '%T) $*"; }
log "속도 측정 끝 기다림"
exec 9> logs/exp0052.lock
flock 9   # exp0052_serve_speed.sh가 끝나 잠금을 놓을 때까지 기다린다
flock -u 9
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1  # Device0만 사용

pick=$(python - <<'PY'
import re
rows = {}
for line in open("logs/exp0052.log", encoding="utf-8", errors="replace"):
    m = re.search(r"\] \S+ \S+ (\S+) 측정 끝 rc=(\d+) .*?환산 ([\d.]+)시간 .* 실패 (\d+)", line)
    if m:
        rows[m.group(1)] = (int(m.group(2)), float(m.group(3)), int(m.group(4)))
c, b8 = rows.get("C"), rows.get("8b-g1-500")
ok8 = bool(c and b8 and b8[0] == 0 and b8[1] <= 6.0 and b8[2] <= c[2])
print(("8b-g1-500" if ok8 else "4b-g1-500"), rows)
PY
)
tag=${pick%% *}
log "선택: $pick"
SRC=data/serving/posting_extract/20261026
OUT=data/serving/posting_extract/20261026_$tag
mkdir -p $OUT
cp -n $SRC/manifest_serving.jsonl $OUT/
for _ in 1 2 3; do
  wait_mem 40
  python run_teacher.py --extract-module extract_v35 --manifest $OUT/manifest_serving.jsonl --out $OUT/labels_serving.jsonl \
    --model ckpt/$tag/merged --batch 64 --max-tokens 12288 --gpu-mem 0.25 && break
  log "분석 중단, 이어서 다시 시도"
  sleep 300
done
log "전체 완료 $(wc -l < $OUT/labels_serving.jsonl)줄"
