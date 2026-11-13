"""신뢰된 배포 설정의 모델·형식 결합만 허용한다. HTTP 요청은 형식을 선택할 수 없다."""

import hashlib
import json
import os
import re
from pathlib import Path, PurePosixPath

from . import web_action_compact as compact
from . import web_action_observation as normalized
from .web_action_protocol import draft_save_review_messages, pending_record_selection_review_messages, independent_file_review_messages, existing_choice_review_messages
from .web_action_protocol import messages as current_messages

MANIFEST_SCHEMA = 'web-action-format-binding.v1'
PARITY_SCHEMA = 'web-action-format-parity.v1'


class FormatterUnavailable(ValueError):
    pass


def formatter_sha256():
    """개행 차이는 정규화하되 실제 정규화기·직렬화 코드 변경은 결합을 무효화한다."""
    files = (Path(normalized.__file__), Path(compact.__file__))
    content = {path.name: hashlib.sha256(path.read_bytes().replace(b'\r\n', b'\n')).hexdigest()
               for path in files}
    return hashlib.sha256(json.dumps(content, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def bounded_json(path, expected_hash):
    if not re.fullmatch('[a-f0-9]{64}', expected_hash):
        raise ValueError()
    with path.open('rb') as stream:
        raw = stream.read(64*1024+1)
    if len(raw) > 64*1024 or hashlib.sha256(raw).hexdigest() != expected_hash:
        raise ValueError()
    result = json.loads(raw)
    if not isinstance(result, dict):
        raise TypeError()
    return result


def configured_format(model_ref):
    version = os.environ.get('WEB_ACTION_MODEL_FORMAT', 'v3')
    if version == 'v3':
        return version
    try:
        if version != 'v4':
            raise ValueError()
        path = Path(os.environ['WEB_ACTION_FORMAT_MANIFEST']).resolve()
        manifest = bounded_json(path, os.environ['WEB_ACTION_FORMAT_MANIFEST_SHA256'])
        fingerprint = formatter_sha256()
        if (set(manifest) != {'schema', 'model_ref', 'formatter_version', 'formatter_sha256', 'parity'}
                or manifest['schema'] != MANIFEST_SCHEMA or manifest['model_ref'] != model_ref
                or manifest['formatter_version'] != compact.SCHEMA
                or manifest['formatter_sha256'] != fingerprint):
            raise ValueError()
        proof = manifest['parity']
        if not isinstance(proof, dict) or set(proof) != {'path', 'sha256'}:
            raise ValueError()
        relative = PurePosixPath(proof['path'])
        if (relative.is_absolute() or len(relative.parts) != 1 or ':' in proof['path']
                or '\\' in proof['path'] or relative.name in {'.', '..'}):
            raise ValueError()
        evidence_path = (path.parent/relative.name).resolve()
        if evidence_path.parent != path.parent:
            raise ValueError()
        evidence = bounded_json(evidence_path, proof['sha256'])
        if (evidence.get('schema') != PARITY_SCHEMA or evidence.get('model_ref') != model_ref
                or evidence.get('formatter_version') != compact.SCHEMA
                or evidence.get('formatter_sha256') != fingerprint
                or evidence.get('messages_byte_identical') is not True
                or evidence.get('roundtrip_identical') is not True
                or type(evidence.get('rows')) is not int or evidence['rows'] < 1
                or not re.fullmatch('[a-f0-9]{64}', evidence.get('source_sha256', ''))):
            raise ValueError()
    except (OSError, ValueError, KeyError, TypeError):
        # 경로·모델 설정·문서 원문을 응답에 포함하지 않는다.
        raise FormatterUnavailable('WEB_ACTION_FORMAT_BINDING_INVALID') from None
    return version


def messages_for_model(model_ref, observation):
    version = configured_format(model_ref)
    review = independent_file_review_messages(observation) or existing_choice_review_messages(observation) or pending_record_selection_review_messages(observation) or draft_save_review_messages(observation)
    if review is not None:
        return review
    if version == 'v3':
        return current_messages(observation)
    if observation.get('schema_version') != normalized.SCHEMA:
        raise FormatterUnavailable('WEB_ACTION_FORMAT_REQUIRES_V3_OBSERVATION')
    try:
        return compact.messages(observation)
    except (AttributeError, KeyError, TypeError, ValueError):
        # 모델 호출 전 실패를 추론 실패나 성공적인 부분 변환으로 기록하지 않는다.
        raise FormatterUnavailable('WEB_ACTION_FORMAT_OBSERVATION_INVALID') from None
