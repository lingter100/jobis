"""교사(32B) 라벨로 작은 Qwen3-VL을 LoRA SFT 학습한다 (백그라운드용).

python train_sft.py --data DIR --labels DIR/labels_v3_32b_train.jsonl --model Qwen/Qwen3-VL-4B-Instruct --out DIR/ckpt_4b
- 학생은 교사와 같은 입력(build_messages)을 받고, 교사 라벨을 모델 출력 형식(인용문만, 위치 없음)으로 되돌린 JSON을 배운다.
- 근거가 많이 틀린 라벨은 뺀다(--max-invalid). 손실은 정답(assistant) 부분에만 건다.
- 끝나면 LoRA를 합친 전체 모델을 OUT/merged에 저장해 vLLM으로 바로 평가할 수 있게 한다.
"""
import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importlib  # noqa: E402


def to_model_format(label):
    """후처리된 v3 라벨 → 모델이 출력해야 하는 형식 (evidence: id·source·quote)."""
    out = {k: v for k, v in label.items() if k != "evidence"}
    out["evidence"] = [{"id": e["id"], "source": e["kind"], "quote": e["quote"]} for e in label["evidence"]]
    return json.dumps(out, ensure_ascii=False, separators=(",", ":"))


def load_examples(data_dir, label_files, max_invalid, limit=None, prompt_version="teacher-v3.1"):
    manifests = {}
    for path in data_dir.glob("manifest_*.jsonl"):
        for line in filter(str.strip, path.read_text(encoding="utf-8").split("\n")):  # splitlines()는 U+2028에서도 나눈다
            it = json.loads(line)
            manifests[it["id"]] = it
    examples, skipped = [], {"failed": 0, "invalid_evidence": 0, "missing_item": 0}
    for path in label_files:
        for line in filter(str.strip, path.read_text(encoding="utf-8").split("\n")):
            r = json.loads(line)
            if r.get("status") != "ok" or r.get("prompt_version") != prompt_version:
                skipped["failed"] += 1
                continue
            st = r["stats"]
            if st["evidence"] and st["invalid"] / st["evidence"] > max_invalid:
                skipped["invalid_evidence"] += 1
                continue
            it = manifests.get(r["id"])
            if not it:
                skipped["missing_item"] += 1
                continue
            examples.append((it, to_model_format(r["label"])))
    return examples[:limit], skipped


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, required=True, help="manifest·tiles가 있는 데이터 폴더 (v1)")
    ap.add_argument("--labels", type=Path, nargs="+", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--epochs", type=float, default=2)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--rank", type=int, default=32)
    ap.add_argument("--grad-accum", type=int, default=16)
    ap.add_argument("--max-length", type=int, default=32768)
    ap.add_argument("--max-invalid", type=float, default=0.2, help="근거 불일치 비율이 이보다 큰 라벨은 제외")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--extract-module", default="extract_v3", help="입력·프롬프트 모듈 (extract_v3 또는 extract_v32, EXP-0009)")
    ap.add_argument("--max-steps", type=int, default=-1, help="동작 확인용")
    ap.add_argument("--seed", type=int, default=20261023, help="학습 시드 (EXP-0011 시드 분산·가중치 평균)")
    ap.add_argument("--label-prompt-version",
                    help="학습 라벨을 만든 교사 프롬프트 버전. 학생 프롬프트와 다를 때만 지정 (EXP-0032 지침 교사)")
    ap.add_argument("--upsample-multi-jobs", type=int, default=1,
                    help="직무가 2개 이상인 공고를 이 배수만큼 반복 학습 (EXP-0014, 1이면 그대로)")
    a = ap.parse_args()
    ext = importlib.import_module(a.extract_module)
    PROMPT, PROMPT_VERSION = ext.PROMPT, ext.PROMPT_VERSION
    prepare = getattr(ext, "prepare", lambda it: it)

    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    import torch
    from datasets import Dataset, Features, Image, Sequence, Value
    from peft import LoraConfig
    from trl import SFTConfig, SFTTrainer

    assert torch.cuda.device_count() == 1, "Device0 하나만 보여야 한다 (CUDA_VISIBLE_DEVICES 확인)"
    examples, skipped = load_examples(a.data, a.labels, a.max_invalid, a.limit, a.label_prompt_version or PROMPT_VERSION)
    if a.upsample_multi_jobs > 1:
        multi = [ex for ex in examples if len(json.loads(ex[1]).get("jobs") or []) >= 2]
        examples += multi * (a.upsample_multi_jobs - 1)
        skipped["upsampled_multi_jobs"] = len(multi) * (a.upsample_multi_jobs - 1)
    print(f"[train] 학습 예시 {len(examples)}건, 제외 {skipped}", flush=True)

    rows = {"prompt": [], "completion": [], "images": []}
    for it, target in examples:
        it = prepare(it)  # v3.2: [목록 정보]를 입력 앞에 붙인다 (추론과 같은 입력)
        parts = [f"[출처] {it['source']}"]
        if it.get("text"):
            label = "이미지와 함께 저장된 화면 텍스트(이미지와 다르면 이미지를 따름)" if it.get("tiles") else "공고 본문"
            parts.append(f"[{label}]\n{it['text']}")
        content = [{"type": "text", "text": "\n\n".join(parts)}] + [{"type": "image"} for _ in it.get("tiles") or []]
        rows["prompt"].append(json.dumps([{"role": "system", "content": [{"type": "text", "text": PROMPT}]},
                                          {"role": "user", "content": content}], ensure_ascii=False))
        rows["completion"].append(json.dumps([{"role": "assistant", "content": [{"type": "text", "text": target}]}],
                                             ensure_ascii=False))
        rows["images"].append([str(a.data / t) for t in it.get("tiles") or []])
    ds = Dataset.from_dict(rows, features=Features({"prompt": Value("string"), "completion": Value("string"),
                                                    "images": Sequence(Image())}))
    ds = ds.map(lambda r: {"prompt": json.loads(r["prompt"]), "completion": json.loads(r["completion"])})

    cfg = SFTConfig(
        output_dir=str(a.out), num_train_epochs=a.epochs, max_steps=a.max_steps, learning_rate=a.lr,
        per_device_train_batch_size=1, gradient_accumulation_steps=a.grad_accum, gradient_checkpointing=True,
        bf16=True, lr_scheduler_type="cosine", warmup_steps=0.03,  # transformers 5: 1 미만이면 비율 logging_steps=5, save_steps=100,
        save_total_limit=3, max_length=a.max_length, report_to=[], dataloader_num_workers=2, seed=a.seed,
    )
    peft = LoraConfig(r=a.rank, lora_alpha=a.rank * 2, lora_dropout=0.05, task_type="CAUSAL_LM",
                      target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"])
    trainer = SFTTrainer(model=a.model, args=cfg, train_dataset=ds, peft_config=peft)
    trainer.model.print_trainable_parameters()
    resume = any(a.out.glob("checkpoint-*"))
    trainer.train(resume_from_checkpoint=resume or None)
    trainer.save_model(str(a.out / "adapter"))

    merged = trainer.model.merge_and_unload()
    merged.save_pretrained(str(a.out / "merged"), safe_serialization=True)
    trainer.processing_class.save_pretrained(str(a.out / "merged"))
    (a.out / "train_info.json").write_text(json.dumps({
        "base_model": a.model, "prompt_version": PROMPT_VERSION, "label_prompt_version": a.label_prompt_version,
        "extract_module": a.extract_module,
        "examples": len(examples), "skipped": skipped,
        "labels": [str(p) for p in a.labels], "epochs": a.epochs, "lr": a.lr, "rank": a.rank,
        "grad_accum": a.grad_accum, "max_length": a.max_length, "max_invalid": a.max_invalid, "seed": a.seed, "upsample_multi_jobs": a.upsample_multi_jobs,
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print("[train] DONE", flush=True)


if __name__ == "__main__":
    main()
