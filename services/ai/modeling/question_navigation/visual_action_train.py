"""합성 화면과 자료 참조 행동의 GPU0 전용 LoRA 시험. 운영 모델을 교체하지 않는다."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import re
import subprocess
import time
from pathlib import Path


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_gpu_budget(total_mib: int, free_mib: int, active: str, *, allow_shared: bool, max_memory_gib: float | None) -> float:
    """공유 실행은 명시한 메모리 상한과 8GiB 여유가 있을 때만 허용한다."""
    if total_mib <= 0 or not 0 <= free_mib <= total_mib:
        raise ValueError("GPU 메모리 조회 불일치")
    if active.strip() and not allow_shared:
        raise RuntimeError("Device0의 기존 프로세스 보존: " + active.strip())
    if allow_shared and max_memory_gib is None:
        raise ValueError("공유 GPU 실행에는 명시적 메모리 상한 필요")
    cap = max_memory_gib if max_memory_gib is not None else total_mib / 1024 * .45
    if not math.isfinite(cap) or not 8 <= cap <= total_mib / 1024:
        raise ValueError("유효하지 않은 GPU 메모리 상한")
    if free_mib < (cap + 8) * 1024:
        raise RuntimeError("학습 상한과 8GiB 여유 메모리 부족")
    return cap


def load_rows(root: Path, split: str) -> list[dict]:
    report = json.loads((root / "report.json").read_text(encoding="utf-8"))
    path = root / f"{split}.jsonl"
    if not report["synthetic_only"] or not report["replay_verified"] or sha(path) != report["data_sha256"][split]:
        raise ValueError("검증/해시 불일치 자료")
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    if not rows or any(row["split"] != split for row in rows):
        raise ValueError("분할 불일치")
    for row in rows:
        images = [part for msg in row["messages"] if isinstance(msg["content"], list)
                  for part in msg["content"] if part["type"] == "image"]
        if len(images) != 1:
            raise ValueError("현재 화면 한 장 필요")
        path = (root / images[0]["image"]).resolve()
        if not path.is_relative_to(root.resolve()) or sha(path) != row["image_sha256"]:
            raise ValueError("화면 경로/해시 불일치")
    return rows


def encode(processor, root: Path, row: dict, max_tokens: int = 8192):
    """화면을 실제 비전 입력으로 넘기고 정답 행동 토큰만 loss에 포함한다."""
    import torch

    messages = json.loads(json.dumps(row["messages"]))
    for message in messages:
        if isinstance(message["content"], list):
            for part in message["content"]:
                if part["type"] == "image":
                    part["image"] = str((root / part["image"]).resolve())
    kwargs = {"tokenize": True, "return_dict": True, "return_tensors": "pt", "enable_thinking": False}
    prefix = processor.apply_chat_template(messages, add_generation_prompt=True, **kwargs)
    full = processor.apply_chat_template(messages + [{"role": "assistant", "content": row["completion"]}],
                                         add_generation_prompt=False, **kwargs)
    length = prefix["input_ids"].shape[1]
    if not torch.equal(prefix["input_ids"], full["input_ids"][:, :length]):
        raise ValueError("학습 프롬프트와 정답 경계 불일치")
    if full["input_ids"].shape[1] > max_tokens:
        raise ValueError("문맥 초과: 화면/정답을 자르지 않고 중단")
    if "pixel_values" not in full or full["pixel_values"].numel() == 0:
        raise ValueError("비전 입력 누락")
    labels = full["input_ids"].clone()
    labels[:, :length] = -100
    if int((labels != -100).sum()) < 5:
        raise ValueError("학습 정답 토큰 부족")
    full["labels"] = labels
    return full


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--accumulation", type=int, default=8)
    parser.add_argument("--encode-only", action="store_true")
    parser.add_argument("--allow-shared-gpu", action="store_true")
    parser.add_argument("--max-memory-gib", type=float)
    parser.add_argument("--memory-probe-only", action="store_true")
    args = parser.parse_args()
    if os.environ.get("CUDA_VISIBLE_DEVICES") != "0" and not args.encode_only:
        raise ValueError("CUDA_VISIBLE_DEVICES=0 필요")
    if not 1 <= args.epochs <= 3 or not 1 <= args.accumulation <= 16:
        raise ValueError("시험 학습 예산 초과")
    args.out.mkdir(parents=True, exist_ok=False)
    import torch
    from transformers import AutoModelForImageTextToText, AutoProcessor

    train = load_rows(args.data, "train")
    dev = load_rows(args.data, "dev")
    if {r["episode"] for r in train} & {r["episode"] for r in dev}:
        raise ValueError("분할 누출")
    processor = AutoProcessor.from_pretrained(args.model, trust_remote_code=False)
    sample = encode(processor, args.data, train[0])
    sample_report = {"input_tokens": sample["input_ids"].shape[1],
                     "label_tokens": int((sample["labels"] != -100).sum()),
                     "pixel_shape": list(sample["pixel_values"].shape), "image_grid": sample["image_grid_thw"].tolist()}
    (args.out / "encode-check.json").write_text(json.dumps(sample_report))
    if args.encode_only:
        print(json.dumps(sample_report), flush=True)
        return
    # 기본은 단독 실행이다. 사용자가 공유 실행을 승인한 경우에도 다른 프로세스를 변경하지 않는다.
    occupied = subprocess.check_output(["nvidia-smi", "-i", "0", "--query-compute-apps=pid", "--format=csv,noheader"], text=True).strip()
    memory = subprocess.check_output(["nvidia-smi", "-i", "0", "--query-gpu=memory.total,memory.free",
                                      "--format=csv,noheader,nounits"], text=True).strip()
    total_mib, free_mib = [int(value.strip()) for value in memory.split(",")]
    cap = check_gpu_budget(total_mib, free_mib, occupied, allow_shared=args.allow_shared_gpu,
                           max_memory_gib=args.max_memory_gib)
    torch.manual_seed(214)
    random.seed(214)
    torch.cuda.set_per_process_memory_fraction(min(cap * 2**30 / torch.cuda.get_device_properties(0).total_memory, 1.), 0)
    started = time.monotonic()
    model = AutoModelForImageTextToText.from_pretrained(args.model, dtype=torch.bfloat16,
                                                        device_map={"": 0}, attn_implementation="sdpa",
                                                        trust_remote_code=False)
    from peft import LoraConfig, get_peft_model

    target_pattern = r"model\.language_model\.layers\.\d+\.(self_attn|linear_attn)\.(q_proj|k_proj|v_proj|o_proj|in_proj_qkv|in_proj_z|in_proj_b|in_proj_a|out_proj)"
    targets = [name for name, _ in model.named_modules() if re.fullmatch(target_pattern, name)]
    if not targets or any("visual" in name for name in targets):
        raise ValueError("언어 행동 LoRA 대상 불일치")
    model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=.05, target_modules=targets,
                                            bias="none", task_type="CAUSAL_LM"))
    model.config.use_cache = False
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    model.enable_input_require_grads()
    trainable = sum(p.numel() for p in model.parameters() if p.requires_grad)
    if any(p.requires_grad for name, p in model.named_parameters() if ".visual." in name):
        raise ValueError("동결할 비전 인코더가 학습 대상임")
    optimizer = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=1e-4, weight_decay=.01)
    if args.memory_probe_only:
        # 화면 크기가 같은 이번 자료에서 긴 대화 8개로 실제 순전파·역전파·optimizer를 확인한다.
        chosen = sorted(train, key=lambda row: len(json.dumps(row["messages"], ensure_ascii=False)), reverse=True)[:8]
        optimizer.zero_grad(set_to_none=True)
        model.train()
        for row in chosen:
            batch = encode(processor, args.data, row).to("cuda")
            loss = model(**batch).loss
            if not torch.isfinite(loss):
                raise ValueError("유한하지 않은 probe loss")
            (loss / len(chosen)).backward()
            del loss, batch
        optimizer.step()
        report = {"status": "memory_probe_passed", "examples": len(chosen), "memory_cap_gib": cap,
                  "peak_allocated_gib": torch.cuda.max_memory_allocated() / 2**30,
                  "peak_reserved_gib": torch.cuda.max_memory_reserved() / 2**30,
                  "elapsed_seconds": time.monotonic() - started, "adapter_saved": False,
                  "source_data_report_sha256": sha(args.data / "report.json")}
        (args.out / "report.json").write_text(json.dumps(report, indent=2))
        print(json.dumps(report), flush=True)
        return
    steps_per_epoch = math.ceil(len(train) / args.accumulation)
    total_steps = args.epochs * steps_per_epoch
    config = {"base": str(args.model), "seed": 214, "epochs": args.epochs, "batch_size": 1,
              "accumulation": args.accumulation, "learning_rate": 1e-4, "optimizer": "AdamW", "weight_decay": .01,
              "lora_r": 16, "lora_alpha": 32, "lora_dropout": .05, "trainable_parameters": trainable,
              "targets": targets, "train_examples": len(train), "dev_examples": len(dev),
              "total_steps": total_steps, "data_report_sha256": sha(args.data / "report.json"),
              "gpu_memory_cap_gib": cap, "initial_gpu_free_mib": free_mib,
              "shared_gpu": bool(occupied), "existing_gpu_pids": occupied.splitlines(),
              "precision": "bfloat16", "vision_frozen": True, "uses_screenshots": True,
              "selection": "minimum_dev_loss_per_epoch", "test_loaded": False}
    (args.out / "config.json").write_text(json.dumps(config, indent=2))
    print(json.dumps({"event": "training_started", **sample_report, "trainable_parameters": trainable}), flush=True)
    best_loss, best_epoch, step = float("inf"), None, 0
    metrics = []
    for epoch in range(args.epochs):
        order = list(range(len(train)))
        random.Random(214 + epoch).shuffle(order)
        model.train()
        optimizer.zero_grad(set_to_none=True)
        total_loss = 0.
        for index, row_id in enumerate(order):
            batch = encode(processor, args.data, train[row_id]).to("cuda")
            loss = model(**batch).loss
            if not torch.isfinite(loss):
                raise ValueError("유한하지 않은 학습 loss")
            remaining = len(order) % args.accumulation
            group_size = remaining if remaining and index >= len(order) - remaining else args.accumulation
            (loss / group_size).backward()
            total_loss += float(loss.detach())
            del loss, batch
            if (index + 1) % args.accumulation == 0 or index + 1 == len(order):
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                step += 1
                warmup = max(1, int(total_steps * .05))
                rate = 1e-4 * (step / warmup if step <= warmup else max(.1, (total_steps - step) / (total_steps - warmup)))
                for group in optimizer.param_groups:
                    group["lr"] = rate
                optimizer.step()
                optimizer.zero_grad(set_to_none=True)
                value = {"event": "step", "epoch": epoch + 1, "step": step,
                         "mean_train_loss": total_loss / (index + 1), "seconds": time.monotonic() - started,
                         "peak_allocated_gib": torch.cuda.max_memory_allocated() / 2**30,
                         "peak_reserved_gib": torch.cuda.max_memory_reserved() / 2**30}
                print(json.dumps(value), flush=True)
        model.eval()
        dev_sum, dev_tokens = 0., 0
        with torch.inference_mode():
            for row in dev:
                batch = encode(processor, args.data, row).to("cuda")
                tokens = int((batch["labels"] != -100).sum())
                loss = float(model(**batch).loss)
                dev_sum += loss * tokens
                dev_tokens += tokens
                del batch
        dev_loss = dev_sum / dev_tokens
        metrics.append({"epoch": epoch + 1, "dev_loss": dev_loss, "mean_train_loss": total_loss / len(train)})
        if dev_loss < best_loss:
            best_loss, best_epoch = dev_loss, epoch + 1
            model.save_pretrained(args.out / "adapter-best", safe_serialization=True)
        (args.out / "epochs.json").write_text(json.dumps(metrics, indent=2))
        print(json.dumps({"event": "epoch_complete", **metrics[-1]}), flush=True)
    report = {"status": "trained", "best_epoch": best_epoch, "best_dev_loss": best_loss,
              "optimizer_steps": step, "elapsed_seconds": time.monotonic() - started,
              "peak_allocated_gib": torch.cuda.max_memory_allocated() / 2**30,
              "peak_reserved_gib": torch.cuda.max_memory_reserved() / 2**30,
              "test_used": False, "config_sha256": sha(args.out / "config.json")}
    (args.out / "report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report), flush=True)


if __name__ == "__main__":
    main()
