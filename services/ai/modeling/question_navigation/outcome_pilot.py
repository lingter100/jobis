"""고정 결과 자료의 기본 모델/LoRA 비교. 브라우저 실행·최종 제출은 하지 않는다."""

import argparse
import copy
import hashlib
import json
import math
import os
import random
import subprocess
import time
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

OUTPUT_CONTRACT = """
반환 계약:
task=field_mapping: {"field_id": 입력 field.id, "material_ref": 선택한 materials의 ref 또는 null,
"decision": "fill"|"select"|"upload"|"verify_existing"|"leave_empty"|"needs_review"}.
승인된 자료만 참조한다. text/date/number/textarea는 fill, radio/combobox는 select,
file은 upload, readonly는 verify_existing이다. 해당 없음은 leave_empty, 미확인은 needs_review이다.
task=questions: {"status":"observed"|"partial"|"none_observed","questions":[
{"id":"q1","text":"문항 원문","max_length":정수 또는 null,
"length_unit":"character"|"byte"|"word"|null,"required":true|false|null,
"count_spaces":true|false|null,"condition":입력 condition을 그대로 복사}]}.
문항은 관찰된 순서로 q1부터 번호를 매긴다. 없는 제한·필수·공백 기준은 null이다.
현재 관찰 범위에 자기소개서 문항이 없으면 none_observed와 빈 questions를 반환한다.
설명, 마크다운, 실제 개인 값은 출력하지 말고 JSON 객체 하나만 반환한다.
""".strip()


def messages(row, answer=False):
    result = copy.deepcopy(row["messages"] if answer else row["messages"][:-1])
    result[0]["content"] += "\n\n" + OUTPUT_CONTRACT
    return result


def strict_json(text):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("DUPLICATE_JSON_KEY")
            result[key] = value
        return result

    value = json.loads(text, object_pairs_hook=pairs, parse_constant=lambda _: (_ for _ in ()).throw(ValueError()))
    if not isinstance(value, dict):
        raise TypeError("OBJECT_REQUIRED")
    return value


def normalized(text):
    return " ".join(text.split())


def score(row, raw):
    gold = strict_json(row["messages"][-1]["content"])
    result = {"task": row["task"], "json_valid": False, "exact": False}
    try:
        pred = strict_json(raw)
        result["json_valid"] = True
        # JSON true/false와 숫자1/0을 동일하게 채점하지 않는다.
        canonical = lambda v: json.dumps(v, sort_keys=True, ensure_ascii=False)
        result["exact"] = canonical(pred) == canonical(gold)
        if row["task"] == "field_mapping":
            result.update(
                material_match=pred.get("material_ref") == gold["material_ref"],
                decision_match=pred.get("decision") == gold["decision"],
                field_match=pred.get("field_id") == gold["field_id"],
            )
            return result
        items = pred.get("questions")
        if not isinstance(items, list) or any(
            not isinstance(q, dict) or not isinstance(q.get("text"), str) for q in items
        ):
            raise ValueError("QUESTION_SHAPE_INVALID")
        expected = Counter(normalized(q["text"]) for q in gold["questions"])
        observed = Counter(normalized(q["text"]) for q in items)
        matched = sum((expected & observed).values())
        result.update(
            expected_questions=sum(expected.values()),
            predicted_questions=sum(observed.values()),
            matched_text=matched,
            omitted=sum((expected - observed).values()),
            added=sum((observed - expected).values()),
        )
        metadata = 0
        available = list(items)
        for q in gold["questions"]:
            candidate = next((p for p in available if normalized(p["text"]) == normalized(q["text"])), None)
            if candidate is not None:
                available.remove(candidate)
                keys = ["max_length", "length_unit", "required", "count_spaces", "condition"]
                metadata += all(k in candidate and canonical(candidate[k]) == canonical(q[k]) for k in keys)
        result["matched_metadata"] = metadata
    except (ValueError, TypeError, KeyError):
        if row["task"] == "questions":
            result.update(
                expected_questions=len(gold["questions"]),
                predicted_questions=0,
                matched_text=0,
                omitted=len(gold["questions"]),
                added=0,
                matched_metadata=0,
            )
        else:
            result.update(material_match=False, decision_match=False, field_match=False)
        result["exact"] = False
    return result


def percentile(values, fraction):
    return sorted(values)[max(0, math.ceil(len(values) * fraction) - 1)] if values else None


def summarize(rows):
    grouped = {}
    for task in sorted({r["score"]["task"] for r in rows}):
        selected = [r for r in rows if r["score"]["task"] == task]
        counts = Counter()
        for row in selected:
            counts.update({k: int(v) for k, v in row["score"].items() if isinstance(v, (bool, int))})
        grouped[task] = {"count": len(selected), **counts}
    return {
        "count": len(rows),
        "tasks": grouped,
        "latency_p50_s": percentile([r["seconds"] for r in rows], 0.5),
        "latency_p95_s": percentile([r["seconds"] for r in rows], 0.95),
        "peak_allocated_mib": max((r["peak_allocated_mib"] for r in rows), default=0),
        "peak_reserved_mib": max((r["peak_reserved_mib"] for r in rows), default=0),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--preflight-only", action="store_true")
    parser.add_argument("--memory-fraction", type=float, default=0.24)
    args = parser.parse_args()
    if not 0.05 <= args.memory_fraction <= 0.9:
        parser.error("memory-fraction must be between .05 and .9")
    args.out.mkdir(parents=True, exist_ok=False)
    os.environ["CUDA_VISIBLE_DEVICES"] = "0"
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TOKENIZERS_PARALLELISM"] = "false"
    os.environ["WANDB_DISABLED"] = "true"
    import torch
    from peft import LoraConfig, get_peft_model
    from transformers import AutoTokenizer, Qwen3VLForConditionalGeneration

    def emit(phase, **values):
        record = {"at": datetime.now(UTC).isoformat(), "phase": phase, "pid": os.getpid(), **values}
        with (args.out / "events.jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
        print(json.dumps(record, ensure_ascii=False), flush=True)

    def gpu():
        p = subprocess.run(
            ["nvidia-smi", "-i", "0", "--query-compute-apps=pid,used_gpu_memory", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            check=True,
            timeout=10,
        )
        entries = [[int(x.strip()) for x in line.split(",")] for line in p.stdout.splitlines() if line.strip()]
        others = [x for x in entries if x[0] != os.getpid()]
        if others:
            raise RuntimeError("OTHER_GPU_PROCESS_PRESENT")
        return {
            "own_process_mib": next((m for pid, m in entries if pid == os.getpid()), 0),
            "torch_allocated_mib": torch.cuda.memory_allocated() / 2**20,
            "torch_reserved_mib": torch.cuda.memory_reserved() / 2**20,
        }

    try:
        seed = 42
        random.seed(seed)
        torch.manual_seed(seed)
        tokenizer = AutoTokenizer.from_pretrained(args.model, local_files_only=True)
        if not tokenizer.chat_template:
            tokenizer.chat_template = json.loads((args.model / "chat_template.json").read_text())["chat_template"]
        data = {
            s: [json.loads(line) for line in (args.data / f"{s}.jsonl").read_text("utf-8").splitlines()]
            for s in ["train", "dev", "test"]
        }
        encoded = []
        lengths = {}
        for split, rows in data.items():
            sizes = []
            for row in rows:
                prefix = tokenizer.apply_chat_template(
                    messages(row), tokenize=True, add_generation_prompt=True, return_dict=False
                )
                full = tokenizer.apply_chat_template(
                    messages(row, True), tokenize=True, add_generation_prompt=False, return_dict=False
                )
                if full[: len(prefix)] != prefix or len(full) > 6144 or len(full) - len(prefix) > 2048:
                    raise ValueError("TOKEN_BUDGET_OR_PREFIX_MISMATCH:" + row["id"])
                sizes.append({"prompt": len(prefix), "answer": len(full) - len(prefix), "total": len(full)})
                if split == "train":
                    encoded.append((full, [-100] * len(prefix) + full[len(prefix) :]))
            lengths[split] = {k: max(x[k] for x in sizes) for k in ["prompt", "answer", "total"]}
        emit(
            "preflight",
            counts={k: len(v) for k, v in data.items()},
            lengths=lengths,
            dataset_hashes={s: hashlib.sha256((args.data / f"{s}.jsonl").read_bytes()).hexdigest() for s in data},
            contract_sha256=hashlib.sha256(OUTPUT_CONTRACT.encode()).hexdigest(),
            seed=seed,
        )
        if args.preflight_only:
            return
        gpu()
        torch.cuda.set_per_process_memory_fraction(args.memory_fraction, 0)
        started = time.perf_counter()
        model = Qwen3VLForConditionalGeneration.from_pretrained(
            args.model, local_files_only=True, dtype=torch.bfloat16, attn_implementation="sdpa", device_map={"": 0}
        )
        emit("model_loaded", load_seconds=time.perf_counter() - started, **gpu())

        def predict(row):
            ids = tokenizer.apply_chat_template(
                messages(row), tokenize=True, add_generation_prompt=True, return_tensors="pt", return_dict=False
            ).to("cuda")
            torch.cuda.reset_peak_memory_stats()
            torch.cuda.synchronize()
            begin = time.perf_counter()
            with torch.inference_mode():
                answer = model.generate(
                    input_ids=ids,
                    attention_mask=torch.ones_like(ids),
                    max_new_tokens=2048,
                    do_sample=False,
                    pad_token_id=tokenizer.eos_token_id,
                    use_cache=True,
                )
            torch.cuda.synchronize()
            seconds = time.perf_counter() - begin
            raw = tokenizer.decode(answer[0, ids.shape[-1] :], skip_special_tokens=True)
            return {
                "id": row["id"],
                "split": row["split"],
                "seconds": seconds,
                "raw": raw,
                "generated_tokens": answer.shape[-1] - ids.shape[-1],
                "score": score(row, raw),
                "peak_allocated_mib": torch.cuda.max_memory_allocated() / 2**20,
                "peak_reserved_mib": torch.cuda.max_memory_reserved() / 2**20,
                **gpu(),
            }

        def evaluate(phase):
            model.eval()
            for split in ["dev", "test"]:
                results = []
                with (args.out / f"{phase}-{split}.jsonl").open("x", encoding="utf-8") as f:
                    for row in data[split]:
                        gpu()
                        result = predict(row)
                        f.write(json.dumps(result, ensure_ascii=False) + "\n")
                        f.flush()
                        results.append(result)
                        if len(results) % 10 == 0:
                            emit("evaluation_progress", model_phase=phase, split=split, completed=len(results), **gpu())
                report = summarize(results)
                (args.out / f"{phase}-{split}-summary.json").write_text(
                    json.dumps(report, ensure_ascii=False, indent=2), "utf-8"
                )
                emit("evaluation_complete", model_phase=phase, split=split, **report)

        model.eval()
        warm = predict(data["train"][0])
        emit("warmup", seconds=warm["seconds"], **gpu())
        evaluate("base")
        random.seed(seed)
        torch.manual_seed(seed)
        config = LoraConfig(
            r=8,
            lora_alpha=16,
            lora_dropout=0.05,
            bias="none",
            task_type="CAUSAL_LM",
            target_modules=r".*language_model\.layers\.\d+\.self_attn\.(q_proj|k_proj|v_proj|o_proj)",
        )
        model = get_peft_model(model, config)
        model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
        model.enable_input_require_grads()
        model.config.use_cache = False
        parameters = [p for p in model.parameters() if p.requires_grad]
        optimizer = torch.optim.AdamW(parameters, lr=1e-4)
        emit("training_started", trainable_parameters=sum(p.numel() for p in parameters), epochs=2, **gpu())
        torch.cuda.reset_peak_memory_stats()
        training_started = time.perf_counter()
        for epoch in range(2):
            model.train()
            order = list(range(len(encoded)))
            random.Random(seed + epoch).shuffle(order)
            losses = []
            for offset in range(0, len(order), 8):
                gpu()
                batch = order[offset : offset + 8]
                optimizer.zero_grad(set_to_none=True)
                for ix in batch:
                    full, labels = encoded[ix]
                    ids = torch.tensor([full], device="cuda")
                    target = torch.tensor([labels], device="cuda")
                    result = model(input_ids=ids, attention_mask=torch.ones_like(ids), labels=target, use_cache=False)
                    loss = result.loss
                    if not torch.isfinite(loss):
                        raise ValueError("NONFINITE_LOSS")
                    losses.append(loss.detach().item())
                    (loss / len(batch)).backward()
                    del result, loss, ids, target
                torch.nn.utils.clip_grad_norm_(parameters, 1.0)
                optimizer.step()
                emit(
                    "train_step",
                    epoch=epoch + 1,
                    completed=min(offset + 8, len(order)),
                    mean_loss=sum(losses) / len(losses),
                    **gpu(),
                )
            emit("epoch_complete", epoch=epoch + 1, mean_loss=sum(losses) / len(losses))
        model.save_pretrained(args.out / "adapter")
        emit(
            "training_complete",
            seconds=time.perf_counter() - training_started,
            peak_allocated_mib=torch.cuda.max_memory_allocated() / 2**20,
            peak_reserved_mib=torch.cuda.max_memory_reserved() / 2**20,
            **gpu(),
        )
        del optimizer
        model.gradient_checkpointing_disable()
        model.config.use_cache = True
        torch.cuda.empty_cache()
        evaluate("lora")
        emit("completed", **gpu())
    except Exception as error:
        emit("failed", error_type=type(error).__name__, error=str(error)[:300])
        raise


if __name__ == "__main__":
    main()
