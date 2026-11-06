"""고정 DOM 의미 선택 자료의 언어 LoRA. 시험셋·시각 인코더는 학습하지 않는다."""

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

from modeling.question_navigation.visual_action_train import check_gpu_budget

from .match_evaluate import load_rows
from .matching import messages, validate_selection


def validate_training_rows(train, dev):
    if not train or not dev:
        raise ValueError("EMPTY_SPLIT")
    for key in ("id", "input_sha256", "family"):
        if {r[key] for r in train} & {r[key] for r in dev}:
            raise ValueError("TRAIN_DEV_LEAKAGE")
    for rows, split in ((train, "train"), (dev, "dev")):
        seen = set()
        for row in rows:
            encoded = json.dumps(row["messages"], ensure_ascii=False, sort_keys=True).encode()
            actual = hashlib.sha256(encoded).hexdigest()
            if (row["split"] != split or actual != row["input_sha256"] or actual in seen
                    or row["messages"] != messages(row["field"], row["candidates"])):
                raise ValueError("TRAINING_INPUT_INVALID")
            seen.add(actual)
            if validate_selection(json.loads(row["completion"]), row["candidates"]) != row["gold"]:
                raise ValueError("TRAINING_TARGET_INVALID")


def encode(processor, row, max_tokens=4096):
    import torch

    kwargs = {"tokenize": True, "return_dict": True, "return_tensors": "pt", "enable_thinking": False}
    prefix = processor.apply_chat_template(row["messages"], add_generation_prompt=True, **kwargs)
    full = processor.apply_chat_template(row["messages"] + [{"role": "assistant", "content": row["completion"]}],
                                         add_generation_prompt=False, **kwargs)
    length = prefix["input_ids"].shape[1]
    if not torch.equal(prefix["input_ids"], full["input_ids"][:, :length]):
        raise ValueError("ASSISTANT_BOUNDARY_MISMATCH")
    if full["input_ids"].shape[1] > max_tokens:
        raise ValueError("CONTEXT_EXCEEDED_NO_TRUNCATION")
    if "pixel_values" in full:
        raise ValueError("UNEXPECTED_VISION_INPUT")
    labels = full["input_ids"].clone()
    labels[:, :length] = -100
    if int((labels != -100).sum()) < 5:
        raise ValueError("TARGET_TOKENS_MISSING")
    full["labels"] = labels
    return full


def main(validate_rows=validate_training_rows, encoder=encode, loader=load_rows):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--model-ref", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--accumulation", type=int, default=8)
    parser.add_argument("--max-memory-gib", type=float, required=True)
    parser.add_argument("--allow-shared-gpu", action="store_true")
    parser.add_argument("--encode-only", action="store_true")
    parser.add_argument("--checkpoint-selection", choices=['minimum-dev-loss', 'final'], default='minimum-dev-loss')
    parser.add_argument("--keep-epoch-adapters", action="store_true",
                        help="개발셋 생성 비교를 위해 epoch별 adapter를 별도로 보존한다")
    args = parser.parse_args()
    if not args.encode_only and os.environ.get("CUDA_VISIBLE_DEVICES") != "0":
        raise ValueError("GPU0_REQUIRED")
    if not 1 <= args.epochs <= 3 or not 1 <= args.accumulation <= 16:
        raise ValueError("EXPERIMENT_BUDGET_EXCEEDED")
    train, dev = loader(args.data, "train"), loader(args.data, "dev")
    validate_rows(train, dev)
    args.out.mkdir(parents=True, exist_ok=False)
    import torch
    from transformers import AutoModelForImageTextToText, AutoProcessor

    processor = AutoProcessor.from_pretrained(args.model, trust_remote_code=False)
    batches = {"train": [encoder(processor, row) for row in train], "dev": [encoder(processor, row) for row in dev]}
    encoding = {split: {"examples": len(values), "max_input_tokens": max(b["input_ids"].shape[1] for b in values),
                        "input_tokens": sum(b["input_ids"].shape[1] for b in values),
                        "target_tokens": sum(int((b["labels"] != -100).sum()) for b in values)}
                for split, values in batches.items()}
    (args.out / "encode-check.json").write_text(json.dumps(encoding, indent=2))
    if args.encode_only:
        print(json.dumps(encoding), flush=True)
        return
    active = subprocess.check_output(["nvidia-smi", "-i", "0", "--query-compute-apps=pid", "--format=csv,noheader"], text=True).strip()
    memory = subprocess.check_output(["nvidia-smi", "-i", "0", "--query-gpu=memory.total,memory.free",
                                      "--format=csv,noheader,nounits"], text=True).strip()
    total, free = [int(x.strip()) for x in memory.split(",")]
    cap = check_gpu_budget(total, free, active, allow_shared=args.allow_shared_gpu, max_memory_gib=args.max_memory_gib)
    torch.manual_seed(214)
    random.seed(214)
    torch.cuda.set_per_process_memory_fraction(min(cap * 2**30 / torch.cuda.get_device_properties(0).total_memory, 1.), 0)
    started = time.monotonic()
    model = AutoModelForImageTextToText.from_pretrained(args.model, dtype=torch.bfloat16, device_map={"": 0},
                                                       attn_implementation="sdpa", trust_remote_code=False)
    from peft import LoraConfig, get_peft_model

    pattern = r"model\.language_model\.layers\.\d+\.(self_attn|linear_attn)\.(q_proj|k_proj|v_proj|o_proj|in_proj_qkv|in_proj_z|in_proj_b|in_proj_a|out_proj)"
    targets = [name for name, _ in model.named_modules() if re.fullmatch(pattern, name)]
    if not targets or any("visual" in name for name in targets):
        raise ValueError("LANGUAGE_LORA_TARGET_INVALID")
    model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=.05, target_modules=targets,
                                            bias="none", task_type="CAUSAL_LM"))
    model.config.use_cache = False
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    model.enable_input_require_grads()
    if any(p.requires_grad for name, p in model.named_parameters() if ".visual." in name):
        raise ValueError("VISION_NOT_FROZEN")
    optimizer = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=1e-4, weight_decay=.01)
    steps = args.epochs * math.ceil(len(train) / args.accumulation)
    config = {"model_ref": args.model_ref, "seed": 214, "epochs": args.epochs, "accumulation": args.accumulation,
              "lora_r": 16, "lora_alpha": 32, "lora_dropout": .05, "learning_rate": 1e-4, "targets": targets,
              "trainable_parameters": sum(p.numel() for p in model.parameters() if p.requires_grad),
              "precision": "bfloat16", "vision_frozen": True, "uses_screenshots": False,
              "memory_cap_gib": cap, "initial_free_mib": free, "existing_pids": active.splitlines(),
              "total_steps": steps, "encoding": encoding, "test_loaded": False,
              "selection": args.checkpoint_selection, "keep_epoch_adapters": args.keep_epoch_adapters,
              "source_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
              "data_report_sha256": hashlib.sha256((args.data / "report.json").read_bytes()).hexdigest()}
    (args.out / "config.json").write_text(json.dumps(config, indent=2))
    print(json.dumps({"event": "training_started", "total_steps": steps, "encoding": encoding}), flush=True)
    best_loss, best_epoch, step = float("inf"), None, 0
    selected_epoch, selected_loss = None, None
    metrics = []
    for epoch in range(args.epochs):
        order = list(range(len(train)))
        random.Random(214 + epoch).shuffle(order)
        model.train()
        optimizer.zero_grad(set_to_none=True)
        loss_sum = 0.
        for index, row_id in enumerate(order):
            batch = {key: value.to("cuda") for key, value in batches["train"][row_id].items()}
            loss = model(**batch).loss
            if not torch.isfinite(loss):
                raise ValueError("NONFINITE_TRAIN_LOSS")
            remaining = len(order) % args.accumulation
            group = remaining if remaining and index >= len(order)-remaining else args.accumulation
            (loss / group).backward()
            loss_sum += float(loss.detach())
            del loss, batch
            if (index+1) % args.accumulation == 0 or index+1 == len(order):
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.)
                step += 1
                warmup = max(1, int(steps * .05))
                rate = 1e-4 * (step/warmup if step <= warmup else max(.1, (steps-step)/(steps-warmup)))
                for group in optimizer.param_groups:
                    group["lr"] = rate
                optimizer.step()
                optimizer.zero_grad(set_to_none=True)
                print(json.dumps({"event": "step", "step": step, "total_steps": steps, "epoch": epoch+1,
                                  "mean_loss": loss_sum/(index+1), "seconds": time.monotonic()-started,
                                  "allocated_gib": torch.cuda.max_memory_allocated()/2**30,
                                  "reserved_gib": torch.cuda.max_memory_reserved()/2**30}), flush=True)
        model.eval()
        dev_loss_sum, dev_tokens = 0., 0
        with torch.inference_mode():
            for source in batches["dev"]:
                batch = {key: value.to("cuda") for key, value in source.items()}
                count = int((batch["labels"] != -100).sum())
                loss = float(model(**batch).loss)
                if not math.isfinite(loss):
                    raise ValueError("NONFINITE_DEV_LOSS")
                dev_loss_sum += loss*count
                dev_tokens += count
                del batch
        dev_loss = dev_loss_sum/dev_tokens
        metrics.append({"epoch": epoch+1, "dev_loss": dev_loss, "train_loss": loss_sum/len(train)})
        if dev_loss < best_loss:
            best_loss, best_epoch = dev_loss, epoch+1
        if args.keep_epoch_adapters:
            epoch_path = args.out / f"adapter-epoch-{epoch+1}"
            if epoch_path.exists():
                raise ValueError("EPOCH_ADAPTER_EXISTS_NO_OVERWRITE")
            model.save_pretrained(epoch_path, safe_serialization=True)
        if ((args.checkpoint_selection == 'minimum-dev-loss' and best_epoch == epoch+1)
                or (args.checkpoint_selection == 'final' and epoch+1 == args.epochs)):
            model.save_pretrained(args.out / "adapter-best", safe_serialization=True)
            selected_epoch, selected_loss = epoch+1, dev_loss
        (args.out / "epochs.json").write_text(json.dumps(metrics, indent=2))
        print(json.dumps({"event": "epoch_complete", **metrics[-1]}), flush=True)
    report = {"status": "trained", "optimizer_steps": step, "best_epoch": best_epoch, "best_dev_loss": best_loss,
              "selected_epoch": selected_epoch, "selected_dev_loss": selected_loss, "selection": args.checkpoint_selection,
              "elapsed_seconds": time.monotonic()-started, "peak_allocated_gib": torch.cuda.max_memory_allocated()/2**30,
              "peak_reserved_gib": torch.cuda.max_memory_reserved()/2**30, "test_used": False,
              "config_sha256": hashlib.sha256((args.out / "config.json").read_bytes()).hexdigest()}
    (args.out / "report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report), flush=True)


if __name__ == "__main__":
    main()
