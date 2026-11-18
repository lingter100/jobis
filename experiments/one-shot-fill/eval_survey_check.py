"""훑기 점검 평가: 칸 목록에서 일부 칸을 일부러 빼고, 화면 그림과 함께 모델에 주어 빠진 칸을 알아차리는지 본다.

코드로 훑은 칸 목록이 화면과 다를 때(사이트가 표준을 지키지 않아 칸을 놓쳤을 때) 모델이 그것을 잡아낼 수 있는지 재려는 것이다.
묶음마다 칸 0~2개를 뺀다. 아무것도 빼지 않은 묶음에서는 "빠진 것 없음"이 정답이다.

usage:
  python eval_survey_check.py --tasks tasks.json --screens DIR --endpoint http://127.0.0.1:8000/v1 --model NAME --out result.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from eval_tasks import KIND, ask, chunks, crop, norm, parse

SYSTEM = (
    "너는 채용 지원서 화면과 그 화면에서 읽어 낸 칸 목록을 비교하는 검수자다. "
    "그림에는 입력 칸으로 보이는데 목록에는 없는 칸을 찾는다. 목록에 이미 있는 칸은 적지 않는다. "
    "빠진 칸이 없으면 빈 목록을 낸다. 답은 JSON 하나만 낸다. 형식: {\"missing\": [\"그림에 보이는 칸 이름\", ...]}"
)


def key(text: str) -> str:
    return re.sub(r"[\s*·:()\[\]/.,-]", "", str(text)).lower()


def build(tasks: list[dict], chunk: int) -> list[dict]:
    cases, seen = [], set()
    for task in tasks:
        if task["site"] in seen:
            continue  # 칸 목록은 지원자와 무관하므로 사이트마다 한 번만 쓴다
        seen.add(task["site"])
        for index, batch in enumerate(chunks(task["fields"], chunk)):
            batch = [field for field in batch if field.get("box")]
            names = [key(field["label"]) for field in batch]
            # 이름이 있고 그 묶음 안에서 하나뿐인 칸만 뺄 후보로 삼는다(같은 이름이 여럿이면 빠졌는지 그림으로 가릴 수 없다).
            candidates = [field for field in batch if len(key(field["label"])) >= 2 and names.count(key(field["label"])) == 1
                          and field["kind"] in ("text", "textarea", "search", "select")]
            if len(batch) < 4:
                continue
            seed = int(hashlib.sha256(f"{task['site']}:{index}".encode()).hexdigest()[:8], 16)
            rng = random.Random(seed)
            count = rng.choice([0, 1, 1, 2]) if candidates else 0
            removed = rng.sample(candidates, min(count, len(candidates)))
            gone = {field["n"] for field in removed}
            cases.append({"site": task["site"], "frame": task["frame"], "split": task["split"], "screen": task["screen"], "batch": batch,
                          "listed": [field for field in batch if field["n"] not in gone], "removed": [field["label"] for field in removed]})
    return cases


def run_case(case: dict, args) -> dict:
    lines = "\n".join(f"- {field.get('context') or '-'} | {field.get('label') or '(이름 없음)'} | {KIND.get(field['kind'], field['kind'])}" for field in case["listed"])
    picture = crop(args.screens / case["screen"], case["batch"], marks=False)
    content = [{"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + picture}},
               {"type": "text", "text": "[읽어 낸 칸 목록]\n" + lines + "\n\n그림에는 있는데 위 목록에 없는 입력 칸을 찾으세요."}]
    try:
        reply, seconds, _ = ask(args.endpoint, args.model, content, args.max_tokens, args.timeout, system=SYSTEM)
    except Exception as error:
        return {**{k: case[k] for k in ("site", "frame", "split", "removed")}, "error": str(error)[:200]}
    answer = parse(reply).get("missing")
    found = [norm(item) for item in answer if isinstance(item, (str, int))] if isinstance(answer, list) else []
    truth = [key(label) for label in case["removed"]]
    listed = {key(field["label"]) for field in case["listed"] if field.get("label")}
    hit = [label for label in truth if any(label and (label in key(item) or key(item) in label) for item in found if len(key(item)) >= 2)]
    extra = [item for item in found if len(key(item)) >= 2 and not any(label in key(item) or key(item) in label for label in truth)]
    return {"site": case["site"], "frame": case["frame"], "split": case["split"], "removed": case["removed"], "found": found, "hit": len(hit),
            "extra": len(extra), "extra_already_listed": sum(1 for item in extra if key(item) in listed), "seconds": round(seconds, 2), "valid": isinstance(answer, list)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--tasks", type=Path, required=True)
    parser.add_argument("--screens", type=Path, required=True)
    parser.add_argument("--endpoint", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--chunk", type=int, default=12)
    parser.add_argument("--max-tokens", type=int, default=400)
    parser.add_argument("--timeout", type=int, default=600)
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()
    cases = build(json.loads(args.tasks.read_text(encoding="utf-8")), args.chunk)
    started = time.time()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        rows = list(pool.map(lambda case: run_case(case, args), cases))
    ok = [row for row in rows if "error" not in row]
    removed = sum(len(row["removed"]) for row in ok)
    clean = [row for row in ok if not row["removed"]]
    summary = {"model": args.model, "cases": len(rows), "failed": len(rows) - len(ok), "invalid_json": sum(1 for row in ok if not row["valid"]),
               "removed": removed, "found": sum(row["hit"] for row in ok), "recall": round(sum(row["hit"] for row in ok) / removed, 4) if removed else None,
               "false_alarms": sum(row["extra"] for row in ok), "false_alarms_already_listed": sum(row["extra_already_listed"] for row in ok),
               "clean_cases": len(clean), "clean_cases_with_alarm": sum(1 for row in clean if row["extra"]),
               "call_mean": round(sum(row["seconds"] for row in ok) / len(ok), 2) if ok else None, "wall_seconds": round(time.time() - started, 1)}
    args.out.write_text(json.dumps({"summary": summary, "rows": rows}, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
