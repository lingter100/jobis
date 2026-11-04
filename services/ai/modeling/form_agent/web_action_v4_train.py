"""v4 실험 자료를 검증한 뒤 기존 언어 LoRA 학습기를 재사용한다."""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

from . import selection_train
from . import web_action_observation_v4 as v4
from .web_action_mixed_train import digest, read_source
from .web_action_v4_data import MIX_SCHEMA, check_action, check_splits, sha


def load_rows(root, split):
    rows, report = read_source(root, split)
    if (report.get('schema') != MIX_SCHEMA or report.get('observation_schema') != v4.SCHEMA
            or report.get('test_read') is not False or report.get('labels_changed') != 0
            or report.get('truncated_rows') != 0 or report.get('original_splits_preserved') is not True):
        raise ValueError('V4_TRAIN_REPORT_INVALID')
    if dict(Counter(row['task_kind'] for row in rows)) != report['by_task_kind'][split]:
        raise ValueError('V4_TRAIN_TASK_COUNTS_CHANGED')
    return rows


def validate_rows(train, dev):
    if not train or not dev:
        raise ValueError('V4_TRAIN_EMPTY_SPLIT')
    groups = {'action': {}, 'material': {}}
    for split, rows in (('train', train), ('dev', dev)):
        for key in ('id', 'input_sha256'):
            if len({row[key] for row in rows}) != len(rows):
                raise ValueError('V4_TRAIN_DUPLICATE_ROW')
        for row in rows:
            source = row['source_row']
            if (row['split'] != split or source['split'] != split
                    or row['task_kind'] not in groups or row['messages'] != source['messages']
                    or row['completion'] != source['completion']
                    or row['input_sha256'] != digest(row['messages'])):
                raise ValueError('V4_TRAIN_WRAPPER_CHANGED')
        for kind in groups:
            groups[kind][split] = [row['source_row'] for row in rows if row['task_kind'] == kind]
            if not groups[kind][split]:
                raise ValueError('V4_TRAIN_TASK_MISSING')
        for row in groups['action'][split]:
            check_action(row, compact=True)
    check_splits({'train': train, 'dev': dev})
    check_splits(groups['action'])
    selection_train.validate_training_rows(groups['material']['train'], groups['material']['dev'])


def validate_preparation(root, model, preparation):
    """실제 tokenizer로 센 결과와 원본 자료·tokenizer가 같아야 실행한다."""
    proof = json.loads(preparation.read_text(encoding='utf-8'))
    if (proof.get('schema') != 'v4-cpu-preparation.v1' or proof.get('gpu_calls') != 0
            or proof.get('weights_loaded') is not False or proof.get('test_read') is not False
            or proof.get('truncation') is not False or proof.get('training_started') is not False
            or proof.get('mix_report_sha256') != sha(root/'report.json')):
        raise ValueError('V4_CPU_PROOF_CHANGED')
    for name in ('tokenizer.json', 'tokenizer_config.json', 'chat_template.jinja'):
        if proof.get('tokenizer_files', {}).get(name) != sha(model/name):
            raise ValueError('V4_TOKENIZER_CHANGED')
    rows = {split: load_rows(root, split) for split in ('train', 'dev')}
    validate_rows(rows['train'], rows['dev'])
    for split, values in rows.items():
        measured = proof['splits'][split]
        if (measured['rows'] != len(values) or measured['over4096'] != 0
                or not 1 <= measured['maximum'] <= 4096):
            raise ValueError('V4_TOKEN_CAPACITY_UNCONFIRMED')
    return rows


def main():
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument('--data', type=Path, required=True)
    parser.add_argument('--model', type=Path, required=True)
    parser.add_argument('--preparation-report', type=Path, required=True)
    args, remaining = parser.parse_known_args()
    rows = validate_preparation(args.data, args.model, args.preparation_report)

    def loader(root, split):
        if root.resolve() != args.data.resolve() or split not in rows:
            raise ValueError('V4_TRAIN_SOURCE_CHANGED')
        # 준비 검사 이후 파일 교체도 기존 해시 검사로 다시 확인한다.
        checked = load_rows(root, split)
        if checked != rows[split]:
            raise ValueError('V4_TRAIN_SOURCE_CHANGED')
        return checked

    # 기존 학습기의 GPU 한도·분할 검사·원문 무절단·dev 선택·기록을 그대로 쓴다.
    sys.argv = [sys.argv[0], '--data', str(args.data), '--model', str(args.model), *remaining]
    selection_train.main(validate_rows=validate_rows, loader=loader)


if __name__ == '__main__':
    main()
