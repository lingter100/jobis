"""전체 4B의 reference/FLA 학습 한 걸음을 비교한다. 기본 동작은 CPU 파일 검사뿐이다.

별도 fast 환경과 --execute가 필요하다. 기존 모델·어댑터·공유 환경에는 쓰지 않는다.
검증·시험 자료를 읽지 않고, 고정된 train 행동의 결과만 새 폴더에 기록한다.
"""

import argparse
import hashlib
import importlib.metadata
import inspect
import json
import math
import os
import random
import re
import statistics
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

GIB = 2**30
KST = timezone(timedelta(hours=9))
TARGET = (r'model\.language_model\.layers\.\d+\.(self_attn|linear_attn)\.'
          r'(q_proj|k_proj|v_proj|o_proj|in_proj_qkv|in_proj_z|in_proj_b|in_proj_a|out_proj)')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save(path, value):
    temporary = path.with_name(path.name+'.next')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    temporary.replace(path)


def train_samples(root, report_sha):
    report_path = root/'report.json'
    if sha(report_path) != report_sha:
        raise ValueError('KERNEL_DATA_REPORT_CHANGED')
    report = json.loads(report_path.read_text(encoding='utf-8'))
    if (report.get('schema') != 'web-action-material-mix.v4-experiment'
            or report.get('original_splits_preserved') is not True or report.get('test_read') is not False
            or report.get('labels_changed') != 0 or report.get('truncated_rows') != 0):
        raise ValueError('KERNEL_TRAIN_SOURCE_NOT_VERIFIED')
    train = root/'train.jsonl'
    if sha(train) != report['data_sha256']['train']:
        raise ValueError('KERNEL_TRAIN_HASH_CHANGED')
    rows = [json.loads(line) for line in train.read_text(encoding='utf-8').splitlines()]
    if len(rows) != report['rows']['train'] or any(row.get('split') != 'train' for row in rows):
        raise ValueError('KERNEL_TRAIN_SPLIT_CHANGED')
    actions = []
    for row in rows:
        if row.get('task_kind') != 'action':
            continue
        source = row['source_row']
        prompts_hash = hashlib.sha256(json.dumps(row['messages'], ensure_ascii=False, sort_keys=True).encode()).hexdigest()
        if (source.get('split') != 'train' or source['messages'] != row['messages']
                or source['completion'] != row['completion'] or prompts_hash != row['input_sha256']
                or json.loads(row['completion']) != source['gold']):
            raise ValueError('KERNEL_ACTION_WRAPPER_CHANGED')
        actions.append(row)
    if len(actions) < 3 or len({row['input_sha256'] for row in actions}) != len(actions):
        raise ValueError('KERNEL_DISTINCT_TRAIN_ROWS_REQUIRED')
    # 전체 tokenizer 재계산 대신 메시지 바이트 길이의 짧음·중간·최장 대표를 고정한다.
    ordered = sorted(actions, key=lambda row: (len(json.dumps(row['messages'], ensure_ascii=False).encode()), row['id']))
    selected = [ordered[index] for index in (len(ordered)//5, len(ordered)//2, len(ordered)-1)]
    return selected, {'report_sha256': report_sha, 'train_sha256': report['data_sha256']['train'],
                      'train_rows': len(rows), 'action_rows': len(actions), 'selection': 'message_bytes_20_50_100_percentile',
                      'validation_read': False, 'test_read': False}


def check_tiny(path):
    report = json.loads(path.read_text(encoding='utf-8'))
    if (report.get('schema') != 'fla-tiny-qwen-lora.v1' or report.get('passed') is not True
            or report.get('full_4b_tested') is not False or not math.isfinite(report.get('gradient_relative_l2', float('nan')))
            or report['gradient_relative_l2'] > .05):
        raise ValueError('KERNEL_TINY_PROOF_MISSING')
    return sha(path)


def weight_inventory(root):
    paths = sorted(root.glob('*.safetensors'))
    if not paths:
        raise ValueError('KERNEL_LOCAL_WEIGHTS_REQUIRED')
    return {path.name: {'size': path.stat().st_size, 'mtime_ns': path.stat().st_mtime_ns} for path in paths}


def gpu_memory():
    result = subprocess.check_output(['nvidia-smi', '-i', '0', '--query-gpu=memory.total,memory.free',
                                      '--format=csv,noheader,nounits'], text=True, timeout=10)
    total, free = [int(value.strip()) for value in result.strip().split(',')]
    return total, free


def own_memory():
    result = subprocess.check_output(['nvidia-smi', '-i', '0', '--query-compute-apps=pid,used_memory',
                                      '--format=csv,noheader,nounits'], text=True, timeout=5)
    for line in result.splitlines():
        values = [value.strip() for value in line.split(',')]
        if len(values) == 2 and values[0] == str(os.getpid()):
            return int(values[1])/1024
    return 0.


def validate_execution(args):
    if os.environ.get('CUDA_VISIBLE_DEVICES') != '0':
        raise ValueError('KERNEL_GPU0_REQUIRED')
    if Path(sys.prefix).resolve() != args.fast_env.resolve() or args.fast_env.name == 'vllm':
        raise ValueError('KERNEL_ISOLATED_ENV_REQUIRED')
    if not 0 < args.torch_cap_gib <= 26 or not args.torch_cap_gib < args.process_cap_gib <= 30:
        raise ValueError('KERNEL_MEMORY_CAP_INVALID')
    output = args.out.resolve()
    if any(output.is_relative_to(root.resolve()) for root in (args.model, args.fast_env, args.data)):
        raise ValueError('KERNEL_OUTPUT_MUST_NOT_TOUCH_SOURCES')
    deadline = datetime.fromisoformat(args.deadline)
    now = datetime.now(KST)
    if (deadline.tzinfo is None or deadline <= now or deadline.astimezone(KST).date() != now.date()
            or (deadline.astimezone(KST).hour, deadline.astimezone(KST).minute, deadline.astimezone(KST).second) > (18, 0, 0)):
        raise ValueError('KERNEL_DEADLINE_INVALID')
    return deadline


def find_fla(dispatcher):
    visited = set()
    current = dispatcher
    while id(current) not in visited:
        visited.add(id(current))
        if inspect.isfunction(current):
            implementation = inspect.getclosurevars(current).nonlocals.get('implementation')
            if implementation is not None and getattr(implementation, '__module__', '').startswith('fla.'):
                return implementation
        current = getattr(current, '__wrapped__', None)
        if current is None:
            break
    raise ValueError('KERNEL_FLA_DISPATCH_NOT_ACTIVE')


def run(args, samples, source, tiny_sha):
    deadline = validate_execution(args)
    total_mib, free_mib = gpu_memory()
    if free_mib < args.process_cap_gib*1024:
        raise ValueError('KERNEL_FREE_MEMORY_INSUFFICIENT')
    if args.out.exists():
        raise ValueError('KERNEL_OUTPUT_EXISTS_NO_REPEAT')
    weights_before = weight_inventory(args.model)
    args.out.mkdir(parents=True)
    sys.dont_write_bytecode = True
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRITON_CACHE_DIR'] = str(args.out/'kernel-cache/triton')
    os.environ['TORCHINDUCTOR_CACHE_DIR'] = str(args.out/'kernel-cache/inductor')
    import torch
    import transformers.models.qwen3_5.modeling_qwen3_5 as qwen
    from peft import LoraConfig, get_peft_model
    from transformers import AutoModelForImageTextToText, AutoProcessor

    from .selection_train import encode

    torch.cuda.set_per_process_memory_fraction(args.torch_cap_gib*GIB/(total_mib*2**20), 0)
    dispatcher = qwen.torch_chunk_gated_delta_rule
    implementation = find_fla(dispatcher)
    reference = inspect.unwrap(dispatcher)
    if reference is dispatcher:
        raise ValueError('KERNEL_REFERENCE_UNWRAP_FAILED')
    processor = AutoProcessor.from_pretrained(args.model, trust_remote_code=False, local_files_only=True)
    batches = [encode(processor, row, max_tokens=4096) for row in samples]
    evidence = {'schema': 'fla-full4b-preflight.v1', 'model_ref': args.model_ref,
                'model_config_sha256': sha(args.model/'config.json'), 'tiny_proof_sha256': tiny_sha,
                'source': source, 'script_sha256': sha(Path(__file__)),
                'samples': [{'id': row['id'], 'input_sha256': row['input_sha256'],
                             'tokens': int(batch['input_ids'].shape[1]),
                             'target_tokens': int((batch['labels'] != -100).sum())}
                            for row, batch in zip(samples, batches, strict=True)],
                'fla_implementation': implementation.__module__, 'torch_cap_gib': args.torch_cap_gib,
                'versions': {name: importlib.metadata.version(name) for name in ('torch', 'transformers', 'peft', 'fla-core')},
                'qwen_source_sha256': sha(Path(inspect.getsourcefile(qwen))),
                'fla_source_sha256': sha(Path(inspect.getsourcefile(implementation))),
                'implementation_reference': 'https://github.com/huggingface/transformers/blob/v5.19.0/src/transformers/models/qwen3_5/modeling_qwen3_5.py',
                'process_cap_gib': args.process_cap_gib, 'initial_free_gib': free_mib/1024,
                'source_weights_written': False, 'adapters_saved': False, 'training_run_restarted': False,
                'comparison': 'same_long_train_action_first_call_then_three_seeded_steps',
                'compile_cache': 'new_output_directory_only',
                'memory_enforcement': 'torch_allocator_cap_and_sampled_process_guard_between_operations',
                'validation_read': False, 'test_read': False, 'complete': False, 'pairs': []}
    save(args.out/'report.json', evidence)
    stop = threading.Event()
    memory = {'peak_process_gib': 0., 'failure': None}

    def monitor():
        while not stop.wait(.5):
            try:
                memory['peak_process_gib'] = max(memory['peak_process_gib'], own_memory())
                if memory['peak_process_gib'] > args.process_cap_gib:
                    memory['failure'] = 'KERNEL_PROCESS_CAP_EXCEEDED'
                if datetime.now(KST) >= deadline:
                    memory['failure'] = 'KERNEL_DEADLINE'
            except (ValueError, OSError, subprocess.SubprocessError):
                memory['failure'] = 'KERNEL_MEMORY_MONITOR_UNAVAILABLE'

    def guard():
        if datetime.now(KST) >= deadline:
            raise RuntimeError('KERNEL_DEADLINE')
        if memory['failure']:
            raise RuntimeError(memory['failure'])

    monitor_thread = threading.Thread(target=monitor, daemon=True)
    monitor_thread.start()
    model = None
    try:
        torch.manual_seed(214)
        random.seed(214)
        model = AutoModelForImageTextToText.from_pretrained(
            args.model, dtype=torch.bfloat16, device_map={'': 0}, attn_implementation='sdpa',
            trust_remote_code=False, local_files_only=True)
        targets = [name for name, _ in model.named_modules() if re.fullmatch(TARGET, name)]
        if not targets or any('visual' in name for name in targets):
            raise ValueError('KERNEL_LORA_TARGET_INVALID')
        model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=.05,
                                               target_modules=targets, bias='none', task_type='CAUSAL_LM'))
        model.config.use_cache = False
        model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={'use_reentrant': False})
        model.enable_input_require_grads()
        trainable = {name: parameter for name, parameter in model.named_parameters() if parameter.requires_grad}
        if any('.visual.' in name for name in trainable):
            raise ValueError('KERNEL_VISION_NOT_FROZEN')
        initial = {name: parameter.detach().cpu().clone() for name, parameter in trainable.items()}
        optimizer = torch.optim.AdamW(list(trainable.values()), lr=1e-4, weight_decay=.01)
        model.train()
        evidence['trainable_parameters'] = sum(parameter.numel() for parameter in trainable.values())
        evidence['parameter_count'] = sum(parameter.numel() for parameter in model.parameters())
        if not 3_000_000_000 < evidence['parameter_count'] < 5_500_000_000:
            raise ValueError('KERNEL_EXPECTED_FULL_4B_MODEL')

        def step(fn, batch, seed):
            guard()
            with torch.no_grad():
                for name, parameter in trainable.items():
                    parameter.copy_(initial[name])
                # 각 조건의 시작 가중치와 optimizer 상태를 같게 하고 할당은 재사용한다.
                for state in optimizer.state.values():
                    for value in state.values():
                        if torch.is_tensor(value):
                            value.zero_()
            optimizer.zero_grad(set_to_none=True)
            torch.manual_seed(seed)
            random.seed(seed)
            qwen.torch_chunk_gated_delta_rule = fn
            gpu_batch = {key: value.to('cuda') for key, value in batch.items()}
            torch.cuda.synchronize()
            torch.cuda.reset_peak_memory_stats()
            started = time.perf_counter()
            loss = model(**gpu_batch).loss
            if not bool(torch.isfinite(loss)):
                raise ValueError('KERNEL_NONFINITE_LOSS')
            loss.backward()
            torch.cuda.synchronize()
            backward_seconds = time.perf_counter()-started
            grads = {name: parameter.grad.detach().float().cpu() for name, parameter in trainable.items()
                     if parameter.grad is not None}
            finite = all(bool(torch.isfinite(value).all()) for value in grads.values())
            if not finite or not any(bool(torch.count_nonzero(value)) for value in grads.values()):
                raise ValueError('KERNEL_NONFINITE_OR_ZERO_GRADIENT')
            # CPU gradient 복사 시간은 학습 한 걸음 시간에서 제외한다.
            torch.cuda.synchronize()
            started = time.perf_counter()
            torch.nn.utils.clip_grad_norm_(list(trainable.values()), 1.)
            optimizer.step()
            torch.cuda.synchronize()
            optimizer_seconds = time.perf_counter()-started
            guard()
            result = {'loss': float(loss.detach()), 'forward_backward_seconds': backward_seconds,
                      'optimizer_seconds': optimizer_seconds, 'step_seconds': backward_seconds+optimizer_seconds,
                      'gradient_tensors': len(grads), 'nonzero_gradient_tensors': sum(bool(torch.count_nonzero(v)) for v in grads.values()),
                      'peak_allocated_gib': torch.cuda.max_memory_allocated()/GIB,
                      'peak_reserved_gib': torch.cuda.max_memory_reserved()/GIB, 'finite': finite}
            del gpu_batch, loss
            return result, grads

        warmup = max(range(3), key=lambda index: batches[index]['input_ids'].shape[1])
        evidence['measured_sample_index'] = warmup
        evidence['shape_coverage'] = 'one_actual_train_shape_only'
        evidence['first_call'] = {}
        for name, fn in [('reference', reference), ('fla', dispatcher)]:
            result, gradients = step(fn, batches[warmup], 214)
            evidence['first_call'][name] = result
            del gradients
            save(args.out/'report.json', evidence)
        # 같은 shape에서 최초 compile과 후속 측정을 분리한다. 새 길이를 섞지 않는다.
        for index in range(3):
            batch = batches[warmup]
            pair, gradients = {}, {}
            for name, fn in [('reference', reference), ('fla', dispatcher)]:
                pair[name], gradients[name] = step(fn, batch, 214+index)
            if set(gradients['reference']) != set(gradients['fla']):
                raise ValueError('KERNEL_GRADIENT_TARGETS_DIFFER')
            difference, denominator = 0., 0.
            for name, reference_gradient in gradients['reference'].items():
                difference += float((reference_gradient-gradients['fla'][name]).square().sum())
                denominator += float(reference_gradient.square().sum())
            relative = math.sqrt(difference/max(denominator, 1e-30))
            loss_error = abs(pair['reference']['loss']-pair['fla']['loss'])
            passed = relative <= .05 and loss_error <= .01+.01*abs(pair['reference']['loss'])
            pair.update(index=index, gradient_relative_l2=relative, loss_absolute_error=loss_error, passed=passed,
                        reference_over_fla=pair['reference']['step_seconds']/pair['fla']['step_seconds'])
            evidence['pairs'].append(pair)
            save(args.out/'report.json', evidence)
            print(json.dumps({'event': 'kernel_pair_complete', 'index': index, 'passed': passed,
                              'gradient_relative_l2': relative, 'reference_over_fla': pair['reference_over_fla']}), flush=True)
            del gradients
            if not passed:
                raise ValueError('KERNEL_FULL_MODEL_PARITY_FAILED')
        evidence.update(complete=True, passed=True,
                        median_step_ratio=statistics.median(pair['reference_over_fla'] for pair in evidence['pairs']))
    except Exception as error:  # 미완료 시험을 기록한 뒤 그대로 전파한다.
        evidence.update(passed=False, failure=type(error).__name__+':'+str(error)[:160])
        raise
    finally:
        qwen.torch_chunk_gated_delta_rule = dispatcher
        stop.set()
        monitor_thread.join(timeout=6)
        evidence['memory_monitor'] = memory
        evidence['source_weight_inventory_unchanged'] = weight_inventory(args.model) == weights_before
        if not evidence['source_weight_inventory_unchanged'] or memory['failure']:
            evidence['passed'] = False
        save(args.out/'report.json', evidence)
        if model is not None:
            model.zero_grad(set_to_none=True)
    return evidence


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, required=True)
    parser.add_argument('--data-report-sha256', required=True)
    parser.add_argument('--tiny-proof', type=Path, required=True)
    parser.add_argument('--model', type=Path)
    parser.add_argument('--model-ref')
    parser.add_argument('--fast-env', type=Path)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--deadline')
    parser.add_argument('--torch-cap-gib', type=float, default=26.)
    parser.add_argument('--process-cap-gib', type=float, default=30.)
    parser.add_argument('--execute', action='store_true')
    args = parser.parse_args()
    samples, source = train_samples(args.data, args.data_report_sha256)
    tiny_sha = check_tiny(args.tiny_proof)
    if not args.execute:
        print(json.dumps({'schema': 'kernel-preflight-files.v1', 'sample_ids': [row['id'] for row in samples],
                          'source': source, 'tiny_proof_sha256': tiny_sha, 'gpu_calls': 0, 'weights_loaded': False}))
        return
    if any(getattr(args, key) is None for key in ('model', 'model_ref', 'fast_env', 'out', 'deadline')):
        raise ValueError('KERNEL_EXECUTION_ARGUMENTS_REQUIRED')
    report = run(args, samples, source, tiny_sha)
    if not report.get('passed'):
        raise SystemExit(2)


if __name__ == '__main__':
    main()
