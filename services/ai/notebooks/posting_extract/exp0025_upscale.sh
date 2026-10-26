#!/bin/bash
# EXP-0025: 이미지 공고 40건의 타일을 2배 확대해 4B로 평가한다(현재 타일 결과와 비교).
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0025_upscale.sh > logs/exp0025.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
source envs/vllm/bin/activate
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
log() { echo "[exp0025] $(date +%F' '%T) $*"; }

log "1) 타일 2배 확대 manifest"
python - <<'PY'
import json
from pathlib import Path
from PIL import Image
v1 = Path("data/training/posting_extract/v1")
ids = set()
for g in ("gold_v1", "gold_v3"):
    ids |= {str(json.loads(l)["id"]) for l in (v1 / g / "sample.jsonl").read_text(encoding="utf-8").split("\n") if l.strip()}
out_dir = v1 / "tiles_x2"
out_dir.mkdir(exist_ok=True)
rows = []
for line in (v1 / "manifest_eval.jsonl").read_text(encoding="utf-8").split("\n"):
    if not line.strip():
        continue
    it = json.loads(line)
    if not it.get("tiles") or str(it["id"]) not in ids:
        continue
    tiles = []
    for t in it["tiles"]:
        dst = out_dir / Path(t).name
        if not dst.exists():
            with Image.open(v1 / t) as im:
                im.convert("RGB").resize((im.width * 2, im.height * 2), Image.BICUBIC).save(dst, quality=92)
        tiles.append(dst.relative_to(v1).as_posix())
    rows.append({**it, "tiles": tiles, "input_variant": "tiles_x2"})
(v1 / "manifest_tiles_x2.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
print("[exp0025] 공고", len(rows), "타일", sum(len(r["tiles"]) for r in rows))
PY
log "2) 평가"
wait_mem 50
python run_teacher.py --extract-module extract_v35 --manifest $V1/manifest_tiles_x2.jsonl \
  --out $V1/labels_v35_4b-tiles_x2_eval.jsonl --model ckpt/4b-v32-e2/merged --batch 64 --max-tokens 12288 \
  --max-model-len 65536 --gpu-mem 0.30 || log "평가 실패"
log "전체 완료"
