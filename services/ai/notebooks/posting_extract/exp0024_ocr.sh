#!/bin/bash
# EXP-0024: 이미지 공고 40건을 EasyOCR로 읽고, OCR 글만(B)·이미지+OCR 글(C)로 4B를 평가한다.
# 사용: cd ~/jobis-gpu && setsid nohup bash exp0024_ocr.sh > logs/exp0024.log 2>&1 &
set -uo pipefail
cd ~/jobis-gpu
source gpu_wait.sh
export CUDA_VISIBLE_DEVICES=$GPU0 HF_HUB_OFFLINE=1
V1=data/training/posting_extract/v1
IDS=$V1/gold_v1/sample.jsonl,$V1/gold_v3/sample.jsonl
log() { echo "[exp0024] $(date +%F' '%T) $*"; }

log "1) OCR"
if [ ! -s try/ocr/easyocr.jsonl ]; then
  wait_mem 20
  HF_HUB_OFFLINE=0 envs/ocr/bin/python ocr_tiles.py --manifest $V1/manifest_eval.jsonl --ids $IDS --out try/ocr/easyocr.jsonl \
    || { log "OCR 실패"; exit 1; }
fi
source envs/vllm/bin/activate
python make_ocr_manifest.py --manifest $V1/manifest_eval.jsonl --ocr try/ocr/easyocr.jsonl \
  --out-only $V1/manifest_ocr_only.jsonl --out-both $V1/manifest_ocr_both.jsonl
for v in only both; do
  log "2) 평가 ocr_$v"
  wait_mem 40
  python run_teacher.py --extract-module extract_v35 --manifest $V1/manifest_ocr_$v.jsonl \
    --out $V1/labels_v35_4b-ocr_${v}_eval.jsonl --model ckpt/4b-v32-e2/merged --batch 64 --max-tokens 12288 --gpu-mem 0.25 \
    || log "평가 실패 ocr_$v"
done
log "전체 완료"
