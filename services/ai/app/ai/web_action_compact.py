"""학습·제품이 공유하는 무손실 v4 직렬화. 제품 기본값은 별도 설정으로 v3를 유지한다."""

import json
from collections import Counter

from . import web_action_observation as v3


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

SCHEMA = 'web-action.model-observation.v4-experiment'
SYSTEM = v3.SYSTEM_V3 + (
    ' Observation format v4 uses lossless dictionaries. Each element inherits element_defaults; '
    'each material inherits material_defaults. Explicit row keys override defaults. '
    'context_ref indexes context_table and supplies the full original context string. '
    'Null means unknown and is different from false, zero or an empty list. '
    'Every element and option remains present. Apply the same action rules to the expanded information.')
TOP = {'schema_version', 'goal', 'target', 'materials', 'history', 'elements', 'execution_state',
       'element_defaults', 'material_defaults', 'context_table'}
ELEMENT = set(v3.normalize_element({'ref': 'e0', 'tag': 'input'}))
MATERIAL = {*v3.MATERIAL_TEXT, 'characters', 'utf16_units'}


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)


def check_normalized(original):
    if not isinstance(original, dict) or original.get('schema_version') != v3.SCHEMA:
        raise ValueError('V4_SOURCE_SCHEMA_INVALID')
    # 다시 정규화했을 때 사라지거나 바뀌는 정보가 있으면 몰래 제거하지 않는다.
    try:
        normalized = v3.normalize(original)
    except (AttributeError, KeyError, TypeError, ValueError):
        raise ValueError('V4_SOURCE_METADATA_INVALID') from None
    if canonical(original) != canonical(normalized):
        raise ValueError('V4_SOURCE_NOT_NORMALIZED')
    elements, materials = original['elements'], original['materials']
    if not 1 <= len(elements) <= 256 or materials is not None and len(materials) > 200:
        raise ValueError('V4_ROW_COUNT_INVALID')
    for rows, key in ((elements, 'ref'), (materials or [], 'material_ref')):
        refs = [row[key] for row in rows]
        if len(refs) != len(set(refs)) or any(not isinstance(ref, str) or not ref for ref in refs):
            raise ValueError('V4_REFERENCE_INVALID')
    if any(len(element['options']) > 256 for element in elements):
        raise ValueError('V4_OPTIONS_TOO_MANY')
    return original


def pack(original):
    """정규 v3 관찰만 받는다. 값·배열 순서·상태·라벨을 바꾸지 않는다."""
    check_normalized(original)
    original = json.loads(canonical(original))
    result = json.loads(canonical(original))
    result['schema_version'] = SCHEMA
    contexts = list(dict.fromkeys(row['context'] for row in original['elements']))
    result['context_table'] = contexts
    index = {value: position for position, value in enumerate(contexts)}
    elements = [{**{key: value for key, value in row.items() if key != 'context'},
                 'context_ref': index[row['context']]} for row in original['elements']]
    result['element_defaults'], result['elements'] = pack_rows(elements)
    result['material_defaults'] = {}
    if original['materials'] is not None:
        result['material_defaults'], result['materials'] = pack_rows(original['materials'])
    if canonical(unpack(result)) != canonical(original):
        raise ValueError('V4_ROUNDTRIP_FAILED')
    return result


def unpack(compact):
    """모르는 키·잘못된 사전 참조는 거절한다. 일부만 복원하는 동작은 없다."""
    if not isinstance(compact, dict) or set(compact) != TOP or compact.get('schema_version') != SCHEMA:
        raise ValueError('V4_ENVELOPE_INVALID')
    contexts = compact['context_table']
    if (not isinstance(contexts, list) or not 1 <= len(contexts) <= 256
            or any(value is not None and (not isinstance(value, str) or len(value) > 1000) for value in contexts)
            or len(set(contexts)) != len(contexts)):
        raise ValueError('V4_CONTEXT_TABLE_INVALID')

    def expand(rows, defaults, allowed, ref):
        if not isinstance(defaults, dict) or set(defaults)-allowed or ref in defaults:
            raise ValueError('V4_DEFAULTS_INVALID')
        if not isinstance(rows, list) or len(rows) > 256:
            raise ValueError('V4_ROWS_INVALID')
        if any(not isinstance(row, dict) or set(row)-allowed or ref not in row for row in rows):
            raise ValueError('V4_ROW_INVALID')
        return [{**defaults, **row} for row in rows]

    elements = expand(compact['elements'], compact['element_defaults'], ELEMENT-{'context'}|{'context_ref'}, 'ref')
    restored = []
    for row in elements:
        reference = row.get('context_ref')
        if type(reference) is not int or not 0 <= reference < len(contexts):
            raise ValueError('V4_CONTEXT_REFERENCE_INVALID')
        restored.append({**{key: value for key, value in row.items() if key != 'context_ref'}, 'context': contexts[reference]})
    materials = compact['materials']
    if materials is None:
        if compact['material_defaults'] != {}:
            raise ValueError('V4_UNKNOWN_MATERIAL_DEFAULTS')
    else:
        materials = expand(materials, compact['material_defaults'], MATERIAL, 'material_ref')
    result = {key: value for key, value in compact.items() if key not in {'element_defaults', 'material_defaults', 'context_table'}}
    result.update(schema_version=v3.SCHEMA, elements=restored, materials=materials)
    return json.loads(canonical(check_normalized(result)))


def messages(observation):
    normalized = v3.normalize(observation)
    return [{'role': 'system', 'content': SYSTEM},
            {'role': 'user', 'content': json.dumps(pack(normalized), ensure_ascii=False, separators=(',', ':'))}]
