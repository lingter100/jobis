"""실제 PC 합성 관찰을 AI 요청 계약과 직렬화기에 넣어 크기를 측정한다."""

import argparse
import hashlib
import json
from collections import Counter
from collections.abc import Mapping
from pathlib import Path

from pydantic import ValidationError

from app.ai.web_action_observation import messages, normalize
from app.ai.web_action_protocol import MAX_OBSERVATION_BYTES, MAX_REQUEST_BYTES, Observation


def token_ids(value):
    """Tokenizer list와 BatchEncoding을 구분한다. dict 키 개수를 토큰 수로 세지 않는다."""
    if isinstance(value, Mapping):
        value = value['input_ids']
    if hasattr(value, 'tolist'):
        value = value.tolist()
    if not isinstance(value, list):
        raise TypeError('TOKEN_IDS_NOT_LIST')
    if value and isinstance(value[0], list):
        if len(value) != 1:
            raise ValueError('TOKEN_BATCH_SIZE_NOT_ONE')
        value = value[0]
    if not value or any(type(item) is not int for item in value):
        raise ValueError('TOKEN_IDS_INVALID')
    return value


def exact_token_count(tokenizer, model_messages):
    rendered = tokenizer.apply_chat_template(model_messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)
    templated = token_ids(tokenizer.apply_chat_template(model_messages, tokenize=True, add_generation_prompt=True, enable_thinking=False))
    encoded = token_ids(tokenizer.encode(rendered, add_special_tokens=False))
    if templated != encoded:
        raise ValueError('CHAT_TEMPLATE_TOKEN_IDS_DIFFER')
    return len(templated)


def pack_rows(rows):
    """실험 전용 무손실 기본값 사전. null과 false를 서로 바꾸지 않는다."""
    if not rows:
        return {}, rows
    encode = lambda value: json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    common = set.intersection(*(set(row) for row in rows))
    defaults = {}
    for key in sorted(common):
        values = Counter(encode(row[key]) for row in rows)
        value, count = values.most_common(1)[0]
        if count > 1:
            defaults[key] = json.loads(value)
    packed = [{key: value for key, value in row.items() if key not in defaults or encode(value) != encode(defaults[key])} for row in rows]
    if encode([{**defaults, **row} for row in packed]) != encode(rows):
        raise ValueError('LOSSLESS_ROW_ROUNDTRIP_FAILED')
    return defaults, packed


def compact_messages(observation, context_table=False):
    original = normalize(observation)
    packed = dict(original)
    packed['schema_version'] = 'web-action.model-observation.compact-capacity-test.v1'
    elements = original['elements']
    if context_table:
        packed['schema_version'] = 'web-action.model-observation.context-table-capacity-test.v1'
        contexts = list(dict.fromkeys(row['context'] for row in elements))
        packed['context_table'] = contexts
        elements = [{**{key: value for key, value in row.items() if key != 'context'},
                     'context_ref': contexts.index(row['context'])} for row in elements]
    packed['element_defaults'], packed['elements'] = pack_rows(elements)
    if original['materials'] is not None:
        packed['material_defaults'], packed['materials'] = pack_rows(original['materials'])
    restored = {key: value for key, value in packed.items() if key not in {'element_defaults', 'material_defaults', 'context_table'}}
    restored['schema_version'] = original['schema_version']
    restored['elements'] = [{**packed['element_defaults'], **row} for row in packed['elements']]
    if context_table:
        restored['elements'] = [{**{key: value for key, value in row.items() if key != 'context_ref'},
                                 'context': packed['context_table'][row['context_ref']]} for row in restored['elements']]
    if original['materials'] is not None:
        restored['materials'] = [{**packed['material_defaults'], **row} for row in packed['materials']]
    if json.dumps(restored, sort_keys=True) != json.dumps(original, sort_keys=True):
        raise ValueError('LOSSLESS_OBSERVATION_ROUNDTRIP_FAILED')
    standard = messages(observation)
    standard[0]['content'] += (' Each element inherits element_defaults; each material inherits material_defaults. '
                               'Only explicitly present keys override defaults. Null and false are distinct. '
                               'This compact transport preserves every element, option and constraint.')
    if context_table:
        standard[0]['content'] += ' context_ref is the zero-based index of the full unchanged group text in context_table.'
    standard[1]['content'] = json.dumps(packed, ensure_ascii=False, separators=(',', ':'))
    return standard


def inspect(source, out):
    original = json.loads(source.read_text(encoding='utf-8'))
    out.mkdir(parents=True, exist_ok=False)
    report = {'schema': 'generic-observation-capacity-ai.v1', 'source_sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
              'source_hashes': original['sourceHashes'], 'synthetic_only': True, 'gpu_calls': 0, 'model_calls': 0,
              'actual_tokenizer_checked': False, 'limits': {'request_bytes': MAX_REQUEST_BYTES, 'observation_bytes': MAX_OBSERVATION_BYTES}, 'cases': []}
    for case in original['results']:
        row = {key: value for key, value in case.items() if key != 'observation'}
        if not case['pcAccepted']:
            report['cases'].append(row)
            continue
        observation = case['observation']
        # 중앙 제한은 소스 선언값과 비교한다. Java 실제 검증 실행과 혼동하지 않는다.
        central = []
        for element in observation['elements']:
            if len(element['options']) > 256:
                central.append('options_length')
            if any(index > 255 for index in element.get('disabledOptions', [])):
                central.append('disabled_option_index')
        row['central_declared_limit_violations'] = sorted(set(central))
        row['request_byte_limit_pass'] = case['aiRequestBytes'] <= MAX_REQUEST_BYTES
        row['observation_budget_bytes'] = len(json.dumps(observation, ensure_ascii=False).encode())
        try:
            Observation.model_validate(observation)
            row['ai_contract_pass'] = True
        except ValidationError as error:
            row['ai_contract_pass'] = False
            row['ai_validation_errors'] = [{'type': item['type'], 'location': list(item['loc']),
                                            'message': item['msg']} for item in error.errors(include_input=False, include_url=False)]
        model_messages = messages(observation)
        raw = json.dumps(model_messages, ensure_ascii=False, separators=(',', ':')).encode()
        row.update(model_json_bytes=len(raw), model_content_characters=sum(len(item['content']) for item in model_messages),
                   model_messages_sha256=hashlib.sha256(raw).hexdigest())
        (out/(case['id']+'.messages.json')).write_bytes(raw)
        compact = json.dumps(compact_messages(observation), ensure_ascii=False, separators=(',', ':')).encode()
        row.update(compact_json_bytes=len(compact), compact_messages_sha256=hashlib.sha256(compact).hexdigest(),
                   lossless_roundtrip=True, compact_model_accuracy_checked=False)
        (out/(case['id']+'.compact.messages.json')).write_bytes(compact)
        shared_context = json.dumps(compact_messages(observation, context_table=True), ensure_ascii=False, separators=(',', ':')).encode()
        row.update(context_table_json_bytes=len(shared_context), context_table_messages_sha256=hashlib.sha256(shared_context).hexdigest())
        (out/(case['id']+'.context.messages.json')).write_bytes(shared_context)
        report['cases'].append(row)
    (out/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(inspect(args.source, args.out), ensure_ascii=False))
