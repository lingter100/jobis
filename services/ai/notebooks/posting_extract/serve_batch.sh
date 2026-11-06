#!/bin/bash
# 서비스 제공용 묶음 분석: 팀 8B G1-500 + 근무조건 v4 계약 (ADR-0074·0084).
# 사용: cd ~/jobis-gpu && setsid nohup bash serve_batch.sh 20261026 > logs/serve_20261026.log 2>&1 &
set -euo pipefail
cd "$HOME/jobis-gpu"
TODAY=${1:?YYYYMMDD}
exec 9> logs/serve_batch.lock
flock -n 9 || { echo "이미 실행 중"; exit 1; }
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1
MODEL=${SERVE_MODEL:-ckpt/8b-g1-500/merged}  # ADR-0074 (이전: ckpt/4b-v32-e2/merged)
EXTRACT=${SERVE_EXTRACT:-extract_v4}
# 긴 이미지 공고의 타일·출력 한도 (EXP-0160). 이전: 타일 16, 출력 12288, 문맥 49152
LIMITS=${SERVE_LIMITS:---max-images 40 --max-tokens 24576 --max-model-len 98304}
# 이전 날짜별 v3 실행 산출물을 덮거나 v3 성공 행을 새 분석으로 오인하지 않는다.
OUT=data/serving/posting_extract/$TODAY
[ "$EXTRACT" != extract_v4 ] || OUT=$OUT-v4
log() { echo "[serve] $(date +%F' '%T) $*"; }

# 추론 프로세스의 정상 종료와 모든 공고의 검증 성공은 다르다.
# 중간에 잘린 JSONL은 덧붙이면 복구할 수 없으므로 원본 그대로 두고 중단한다.
check_records() {
  python - "$OUT" "$EXTRACT" "$MODEL" "$1" <<'PY'
import hashlib
import importlib
import json
import os
import sys
from pathlib import Path

out, module, model, phase = sys.argv[1:]

def records(path, required=False):
    if not path.exists():
        if required:
            raise ValueError("missing_manifest")
        return []
    text = path.read_text(encoding="utf-8")
    if path.name == "labels_serving.jsonl" and text and not text.endswith("\n"):
        raise ValueError("unterminated_output")
    rows = [json.loads(line) for line in text.split("\n") if line.strip()]
    if any(not isinstance(row, dict) or type(row.get("id")) is not int for row in rows):
        raise ValueError("record_shape")
    return rows

try:
    manifest = Path(out) / "manifest_serving.jsonl"
    inputs = records(manifest, required=True)
    expected = {row["id"] for row in inputs}
    if len(expected) != len(inputs):
        raise ValueError("duplicate_manifest_id")
    outputs = records(Path(out) / "labels_serving.jsonl")
    if any(row["id"] not in expected for row in outputs):
        raise ValueError("unexpected_output_id")
    ext = importlib.import_module(module)
    binding = {
        "schema_version": "posting-serving-run.v1",
        "manifest_sha256": hashlib.sha256(manifest.read_bytes()).hexdigest(),
        "extract_module": module, "model": model, "prompt_version": ext.PROMPT_VERSION,
        "postprocess_version": getattr(ext, "POSTPROCESS_VERSION", None),
    }
    binding_path = Path(out) / "run_binding.json"
    if binding_path.exists():
        if json.loads(binding_path.read_text(encoding="utf-8")) != binding:
            raise ValueError("run_binding_mismatch")
    elif outputs or phase != "existing":
        # 이전 출력만으로는 당시 원문을 증명할 수 없으므로 자동으로 새 실행에 편입하지 않는다.
        raise ValueError("unbound_output")
    else:
        temporary = binding_path.with_suffix(f".tmp-{os.getpid()}")
        try:
            temporary.write_text(json.dumps(binding, sort_keys=True) + "\n", encoding="utf-8")
            os.replace(temporary, binding_path)
        finally:
            temporary.unlink(missing_ok=True)
    if phase == "complete":
        done = {row["id"] for row in outputs if row.get("status") == "ok"
                and row.get("model") == model and row.get("prompt_version") == ext.PROMPT_VERSION
                and row.get("postprocess_version") == getattr(ext, "POSTPROCESS_VERSION", None)
                and row.get("finish_reason") == "stop" and isinstance(row.get("label"), dict)
                and row["label"].get("schema_version") == ext.SCHEMA_VERSION}
        print(f"[serve] 검증 성공 {len(done)}/{len(expected)}", flush=True)
        if done != expected:
            sys.exit(1)
except (OSError, ValueError, TypeError, ImportError, AttributeError) as exc:
    print(f"[serve] 입력·출력 확인 실패 ({type(exc).__name__}); 원본 파일 보존", file=sys.stderr)
    sys.exit(1)
PY
}

log "1) 입력 만들기"
[ -s "$OUT/manifest_serving.jsonl" ] || python build_serving_manifest.py --data data --out "$OUT" --today "$TODAY" --max-tiles 40 || { log "입력 실패"; exit 1; }
check_records existing || exit 1
log "2) 분석 ($MODEL, $EXTRACT)"
for attempt in 1 2 3; do
  wait_mem 40
  if python run_teacher.py --extract-module "$EXTRACT" --manifest "$OUT/manifest_serving.jsonl" --out "$OUT/labels_serving.jsonl" \
    --model "$MODEL" --batch 64 --retry-batch-size 64 $LIMITS --gpu-mem 0.25; then
    if check_records complete; then
      log "전체 완료"
      exit 0
    fi
    # 의미 오류는 run_teacher의 최대 2회 재추출로 제한한다. 바깥 반복으로 상한을 늘리지 않는다.
    log "분석 검증 실패: 자동 재추출 종료; 기존 결과 보존"
    exit 1
  fi
  check_records existing || exit 1
  if [ "$attempt" -lt 3 ]; then
    log "추론 프로세스 중단, 이어서 다시 시도 ($attempt/3)"
    sleep 300
  fi
done
log "분석 실패: 재시도 후에도 미완료 공고가 남음; 기존 결과 보존"
exit 1
