"""기존 dev 메시지와 공통 직렬화기의 바이트 일치 증거만 만든다. 모델 활성화는 하지 않는다."""

import argparse
import hashlib
import json
from pathlib import Path

from app.ai import web_action_compact as compact
from app.ai import web_action_observation as v3
from app.ai.web_action_formatter import MANIFEST_SCHEMA, PARITY_SCHEMA, formatter_sha256


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')


def prove(source, expected_sha256, model_ref, out):
    raw = source.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected_sha256:
        raise ValueError('FORMAT_PARITY_SOURCE_CHANGED')
    rows = [json.loads(line) for line in raw.decode('utf-8').splitlines()]
    if not rows or any(row.get('split') != 'dev' for row in rows):
        raise ValueError('FORMAT_PARITY_DEV_ONLY')
    for row in rows:
        observed = row['observation']
        if encode(compact.messages(observed)) != encode(row['messages']):
            raise ValueError('FORMAT_PARITY_MESSAGE_BYTES_DIFFER')
        normalized = v3.normalize(observed)
        if compact.canonical(compact.unpack(compact.pack(normalized))) != compact.canonical(normalized):
            raise ValueError('FORMAT_PARITY_ROUNDTRIP_DIFFERS')
    out.mkdir(parents=True, exist_ok=False)
    fingerprint = formatter_sha256()
    parity = {'schema': PARITY_SCHEMA, 'model_ref': model_ref, 'formatter_version': compact.SCHEMA,
              'formatter_sha256': fingerprint, 'source_sha256': expected_sha256, 'rows': len(rows),
              'messages_byte_identical': True, 'roundtrip_identical': True,
              'model_calls': 0, 'product_quality_accepted': False}
    parity_raw = encode(parity)
    (out/'parity.json').write_bytes(parity_raw)
    binding = {'schema': MANIFEST_SCHEMA, 'model_ref': model_ref,
               'formatter_version': compact.SCHEMA, 'formatter_sha256': fingerprint,
               'parity': {'path': 'parity.json', 'sha256': hashlib.sha256(parity_raw).hexdigest()}}
    binding_raw = encode(binding)
    (out/'binding.json').write_bytes(binding_raw)
    return {'rows': len(rows), 'messages_byte_identical': True, 'formatter_sha256': fingerprint,
            'manifest_sha256': hashlib.sha256(binding_raw).hexdigest(),
            'model_calls': 0, 'environment_changed': False, 'product_quality_accepted': False}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--source-sha256', required=True)
    parser.add_argument('--model-ref', required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(prove(args.source, args.source_sha256, args.model_ref, args.out)))
