"""기존 train/dev의 정답 정체성을 유지해 제품 설명·후보 순서를 보강한다. test는 읽지 않는다."""

import argparse
import hashlib
import json
import random
from pathlib import Path

from app.ai.material_selection_protocol import NONE, messages

from .match_evaluate import load_rows
from .product_evaluate import convert
from .selection_train import validate_training_rows


def converted(row, order):
    source = {**row, "candidates": [row["candidates"][i] for i in order]}
    item = convert(source)
    if item["payload"] is None:
        return None
    item = item["payload"]["items"][0]
    aliases = {c["material_ref"]: f"r{i}" for i, c in enumerate(source["candidates"])}
    gold = aliases.get(row["gold"])
    value = messages(item["field"], item["candidates"])
    digest = hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    return {**row, "id": "product-"+digest[:20], "field": item["field"], "candidates": item["candidates"],
            "messages": value, "gold": gold, "completion": json.dumps({"material_ref": gold or NONE}),
            "input_sha256": digest, "source_id": row["id"], "source_input_sha256": row["input_sha256"],
            "transform": "product-minimum-description+reference-permutation.v1"}


def build(source, out):
    sets = {}; sources = {}; counts = {}
    for split in ("train", "dev"):
        rows = load_rows(source, split)
        sources[split] = hashlib.sha256((source/(split+".jsonl")).read_bytes()).hexdigest()
        # 풍부한 관찰 형식의 기존 회귀 능력도 유지한다. dev는 후보 순서를 늘리지 않는다.
        mixed = list(rows); seen = {r["input_sha256"] for r in mixed}; omitted = 0
        for row in rows:
            for variant in range(2 if split == "train" else 1):
                order = list(range(len(row["candidates"])))
                if variant:
                    random.Random("214-product-"+row["id"]).shuffle(order)
                added = converted(row, order)
                if added is None or added["input_sha256"] in seen:
                    omitted += 1; continue
                seen.add(added["input_sha256"]); mixed.append(added)
        sets[split] = mixed
        counts[split] = {"source": len(rows), "added": len(mixed)-len(rows), "omitted_empty_or_duplicate": omitted}
    validate_training_rows(sets["train"], sets["dev"])
    out.mkdir(parents=True, exist_ok=False)
    hashes = {}
    for split, rows in sets.items():
        content = "".join(json.dumps(row, ensure_ascii=False)+"\n" for row in rows).encode()
        (out/(split+".jsonl")).write_bytes(content)
        hashes[split] = hashlib.sha256(content).hexdigest()
    report = {"schema": "dom-selection-data.v1", "synthetic_only": True, "replay_verified": True,
              "verification_scope": "원본의 실행 검증을 상속한 의미 선택 정답 보존 변환. 새 브라우저 시연이 아니다.",
              "rows": {s: len(r) for s, r in sets.items()}, "data_sha256": hashes, "counts": counts,
              "source_sha256": sources, "test_loaded": False, "real_platforms": 0,
              "split_policy": "원본 train/dev의 문항 유형 분할 유지, 후보 순서는 train 내부에서만 보강"}
    (out/"report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(build(args.source, args.out), ensure_ascii=False))
