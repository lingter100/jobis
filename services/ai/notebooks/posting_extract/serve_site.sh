#!/bin/bash
# 개발 사이트 미분석 공고(build_site_manifest.py 결과)를 서비스 모델로 분석한다 (EXP-0161).
# 모델 8B G1-500, 후처리 v3.7(EXP-0153), 한도는 EXP-0160 채택값. 끝난 행은 건너뛰므로 다시 실행하면 이어서 한다.
# 사용: cd ~/jobis-gpu && setsid nohup bash serve_site.sh data/site_fill/<날짜> > logs/serve_site_<날짜>.log 2>&1 < /dev/null &
set -uo pipefail
cd ~/jobis-gpu
exec 9> logs/serve_site.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1  # Device0만 사용
DIR=${1:?build_site_manifest.py 출력 폴더}
MODEL=${SERVE_MODEL:-ckpt/8b-g1-500/merged}
LIMITS=${SERVE_LIMITS:---max-images 40 --max-tokens 24576 --max-model-len 98304}
log() { echo "[site] $(date +%F' '%T) $*"; }

for attempt in 1 2; do
  wait_mem ${SITE_MEM:-50}  # --gpu-mem 0.30은 약 43GB
  log "분석 $attempt회차"
  python run_teacher.py --extract-module extract_v37 --manifest "$DIR/manifest_site.jsonl" --out "$DIR/labels_site.jsonl" \
    --model "$MODEL" --batch 64 --gpu-mem 0.30 $LIMITS || log "분석 실패 ($attempt회차)"
done
python - "$DIR/labels_site.jsonl" <<'PY'
import collections, json, sys
best = {}
for line in open(sys.argv[1], encoding="utf-8"):
    r = json.loads(line)
    if r.get("status") == "ok" or r["id"] not in best:
        best[r["id"]] = r
print("[site] 결과", len(best), dict(collections.Counter(r.get("status") for r in best.values())), flush=True)
PY
log "전체 완료"
