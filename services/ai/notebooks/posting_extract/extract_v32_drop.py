"""v3.2 입력에서 일부 공고(약 30%)의 목록 정보를 빼고 학습하는 입력 (EXP-0010 목록 정보 드롭아웃).

어느 공고를 뺄지는 id 해시로 정해 학습·재계산(relabel)이 같은 결과를 낸다.
뺀 공고의 라벨은 목록 정보가 있는 입력으로 v3.2 후처리를 한 뒤, 목록 정보 안의 근거를 지우고
그 근거만 있던 사실은 not_stated로 바꾼다(본문만 보면 원문에 없는 사실이다). 나머지 근거 위치는 본문 기준으로 옮긴다.
"""
import hashlib

import extract_v3
import extract_v32
from extract_v3 import MODEL_SCHEMA, SCHEMA_VERSION, known_ratio  # noqa: F401 -- run_teacher가 같은 이름으로 쓴다

PROMPT_VERSION = extract_v32.PROMPT_VERSION
PROMPT = extract_v32.PROMPT
DROP_RATE = 0.3


def dropped(item):
    return hashlib.sha256(str(item["id"]).encode()).digest()[0] < int(256 * DROP_RATE)


def prepare(item):
    return item if dropped(item) else extract_v32.prepare(item)


def build_messages(item, tile_root):
    messages = extract_v3.build_messages(prepare(item), tile_root)
    messages[0]["content"] = PROMPT
    return messages


def postprocess(raw_text, item):
    label, stats = extract_v32.postprocess(raw_text, item)
    stats["header_facts_dropped"] = 0
    head = extract_v32.header(item)
    if not dropped(item) or not head:
        return label, stats
    shift = len(head) + (2 if item.get("text") else 0)  # prepare가 붙인 "목록 정보\n\n"
    removed = set()
    for e in label["evidence"]:
        if e["start"] is not None and e["start"] < len(head):
            removed.add(e["id"])
        elif e["start"] is not None:
            e["start"] -= shift
            e["end"] -= shift
    label["evidence"] = [e for e in label["evidence"] if e["id"] not in removed]

    def fix(fact):
        if not fact["evidence_ids"]:
            return
        fact["evidence_ids"] = [x for x in fact["evidence_ids"] if x not in removed]
        if fact["state"] == "known" and not fact["evidence_ids"]:
            fact.update(value=None, state="not_stated")
            stats["header_facts_dropped"] += 1

    extract_v3._walk_facts(label, fix)
    return label, stats
