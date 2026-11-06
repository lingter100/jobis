"""기존 4B LoRA 엔진으로 DOM 요소·행동만 학습한다. 공식 시험셋은 읽지 않는다."""
import hashlib
import json

from .selection_train import encode, main
from .web_actions import messages, validate_action


def validate_rows(train, dev):
    if not train or not dev:
        raise ValueError('EMPTY_SPLIT')
    for key in ('id', 'task_id', 'website', 'input_sha256'):
        if {r[key] for r in train} & {r[key] for r in dev}:
            raise ValueError('TRAIN_DEV_LEAKAGE')
    for rows, split in ((train, 'train'), (dev, 'dev')):
        seen = set()
        for row in rows:
            digest = hashlib.sha256(json.dumps(row['messages'], ensure_ascii=False, sort_keys=True).encode()).hexdigest()
            if row['split'] != split or digest != row['input_sha256'] or digest in seen:
                raise ValueError('TRAINING_INPUT_INVALID')
            if row['messages'] != messages(row['observation']) or validate_action(json.loads(row['completion']), row['observation']) != row['gold']:
                raise ValueError('TRAINING_TARGET_INVALID')
            seen.add(digest)


def encode_action(processor, row):
    return encode(processor, row, max_tokens=1536)


def load_rows(root, split):
    report = json.loads((root/'report.json').read_text(encoding='utf-8'))
    raw = (root/(split+'.jsonl')).read_bytes()
    if report.get('schema') != 'mind2web-action-encoded.v1' or hashlib.sha256(raw).hexdigest() != report['data_sha256'][split]:
        raise ValueError('DATA_HASH_MISMATCH')
    return [json.loads(line) for line in raw.decode().splitlines()]


if __name__ == '__main__':
    main(validate_rows=validate_rows, encoder=encode_action, loader=load_rows)
