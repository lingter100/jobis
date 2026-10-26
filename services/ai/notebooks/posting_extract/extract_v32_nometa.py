"""v3.2 프롬프트에 목록 정보 없이 상세 본문만 넣는 입력 (EXP-0010).

목록 정보가 없는 경로(예: 사용자가 붙여 넣은 공고)에서 v3.2 모델이 얼마나 버티는지 재는 데 쓴다.
출력 형식·후처리는 v3와 같고, 프롬프트 버전은 v3.2와 같다(같은 모델·같은 프롬프트에서 입력만 다르다).
"""
import extract_v3
import extract_v32
from extract_v3 import MODEL_SCHEMA, SCHEMA_VERSION, known_ratio  # noqa: F401 -- run_teacher가 같은 이름으로 쓴다

PROMPT_VERSION = extract_v32.PROMPT_VERSION
PROMPT = extract_v32.PROMPT


def prepare(item):
    return item


def build_messages(item, tile_root):
    messages = extract_v3.build_messages(item, tile_root)
    messages[0]["content"] = PROMPT
    return messages


def postprocess(raw_text, item):
    label, stats = extract_v3.postprocess(raw_text, item)
    stats["header_url_dropped"] = 0
    return label, stats
