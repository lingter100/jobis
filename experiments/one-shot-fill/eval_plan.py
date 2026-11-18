"""한 번에 채우기 평가: 지원서 칸 목록과 이력을 모델에 주고 '칸마다 어느 이력 항목을 넣을지' 표를 받아 정답과 비교한다.

- 입력: fields-<site>.json (칸 목록과 정답 연결), profile.json (시험 계정 이력·자기소개서·첨부 목록)
- 모델: OpenAI 호환 주소(vLLM 등). 실제 지원서에는 아무것도 넣지 않는다.
- 출력: 묶음별 응답 원문과 채점 결과(JSON).

usage:
  python eval_plan.py --data DIR --site daou --endpoint http://127.0.0.1:8000/v1 --model NAME --out OUT.json
"""
from __future__ import annotations

import argparse
import json
import re
import time
import urllib.request
from collections import OrderedDict
from pathlib import Path

SYSTEM = (
    "너는 채용 지원서의 빈칸에 지원자의 이력 항목을 짝짓는 도우미다. "
    "각 칸에 넣을 이력 항목의 id를 고른다. 이력에 맞는 항목이 없으면 null로 둔다. "
    "값을 지어내지 않는다. 이력 목록에 있는 id만 쓴다. 답은 JSON 하나만 낸다."
)


def load(data: Path, site: str):
    fields = json.loads((data / f"fields-{site}.json").read_text(encoding="utf-8"))["fields"]
    raw = json.loads((data / "profile.json").read_text(encoding="utf-8"))
    return fields, raw


def resume_items(raw: dict):
    """이력의 각 값을 짧은 id로 부른다. 돌려주는 것: (모델에 보여 줄 줄 목록, materialRef -> id)."""
    labels = {}
    for section in raw["schema"]:
        for field in section["fields"]:
            labels[(section["kind"], field["key"])] = (section["label"], field["label"])
    lines, by_ref = [], {}
    count = {}
    for row in raw["profile"]["rows"]:
        count[row["kind"]] = count.get(row["kind"], 0) + 1
        head = f"{row['kind'][:3]}{count[row['kind']]}"
        for key, value in row["values"].items():
            if value is None or not str(value).strip():
                continue
            item = f"{head}.{key}"
            section, label = labels.get((row["kind"], key), (row["kind"], key))
            lines.append(f"{item} | {section} · {row['title']} · {label} | {str(value)[:120]}")
            by_ref[f"profile:{row['id']}:{key}"] = item
    return lines, by_ref


def chunks(fields: list[dict], size: int):
    """화면의 묶음(context) 단위로 나누되 한 요청에 size칸을 넘기지 않는다."""
    groups: "OrderedDict[str, list[int]]" = OrderedDict()
    last = ""
    for index, field in enumerate(fields):
        key = field.get("context") or last
        last = key
        groups.setdefault(key, []).append(index)
    batch: list[int] = []
    for indexes in groups.values():
        if batch and len(batch) + len(indexes) > size:
            yield batch
            batch = []
        batch += indexes
        while len(batch) > size:
            yield batch[:size]
            batch = batch[size:]
    if batch:
        yield batch


def field_line(index: int, field: dict) -> str:
    kind = field.get("role") or field.get("type") or field.get("tag") or field.get("kind") or ""
    parts = [f"#{index}", field.get("context") or "-", field["label"] or "(이름 없음)", kind]
    if field.get("required"):
        parts.append("필수")
    if field.get("options"):
        parts.append("선택지: " + ", ".join(field["options"][:20]))
    return " | ".join(parts)


def ask(endpoint: str, model: str, system: str, user: str, max_tokens: int, timeout: int):
    body = json.dumps({
        "model": model, "temperature": 0, "max_tokens": max_tokens,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }).encode("utf-8")
    request = urllib.request.Request(endpoint.rstrip("/") + "/chat/completions", data=body,
                                     headers={"Content-Type": "application/json"})
    started = time.time()
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.loads(response.read().decode("utf-8"))
    return payload["choices"][0]["message"]["content"], time.time() - started, payload.get("usage", {})


def parse(text: str) -> dict:
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        return {}
    try:
        value = json.loads(match.group(0))
    except json.JSONDecodeError:
        return {}
    return value if isinstance(value, dict) else {}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--site", required=True)
    parser.add_argument("--endpoint", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--chunk", type=int, default=20)
    parser.add_argument("--max-tokens", type=int, default=1500)
    parser.add_argument("--timeout", type=int, default=600)
    args = parser.parse_args()

    fields, raw = load(args.data, args.site)
    lines, by_ref = resume_items(raw)
    known = set(by_ref.values())
    # 정답: 실제 실행에서 확인된 이력 연결. 자기소개서·파일은 이번 채점에서 뺀다(이력 항목 짝짓기만 본다).
    truth = {index: by_ref[field["material"]] for index, field in enumerate(fields)
             if field.get("material") in by_ref}
    # 자료가 없다고 확인된 칸: null이 정답이다.
    empty = {index for index, field in enumerate(fields) if field["status"] == "unavailable" and not field.get("material")}

    answers, calls = {}, []
    for batch in chunks(fields, args.chunk):
        user = ("[이력]\n" + "\n".join(lines) + "\n\n[지원서 칸]\n" + "\n".join(field_line(i, fields[i]) for i in batch) +
                "\n\n각 칸 번호에 넣을 이력 id를 고르세요. 형식: {\"#번호\": \"id\" 또는 null}. 위 칸 번호를 모두 포함하세요.")
        try:
            text, seconds, usage = ask(args.endpoint, args.model, SYSTEM, user, args.max_tokens, args.timeout)
        except Exception as error:  # 한 묶음이 실패해도 나머지를 잰다
            calls.append({"fields": batch, "error": str(error)[:200]})
            continue
        parsed = parse(text)
        for key, value in parsed.items():
            number = re.sub(r"\D", "", str(key))
            if number and int(number) in batch:
                answers[int(number)] = value if isinstance(value, str) else None
        calls.append({"fields": batch, "seconds": round(seconds, 2), "usage": usage, "parsed": len(parsed), "raw": text})

    correct = sum(1 for index, item in truth.items() if answers.get(index) == item)
    wrong = sum(1 for index, item in truth.items() if answers.get(index) not in (None, item))
    missed = sum(1 for index in truth if answers.get(index) is None)
    invented = sum(1 for value in answers.values() if value is not None and value not in known)
    false_fill = sum(1 for index in empty if answers.get(index) is not None)
    seconds = [call["seconds"] for call in calls if "seconds" in call]
    result = {
        "site": args.site, "model": args.model, "chunk": args.chunk, "fields": len(fields),
        "truth": len(truth), "correct": correct, "wrong": wrong, "missed": missed,
        "accuracy": round(correct / len(truth), 4) if truth else None,
        "shouldBeEmpty": len(empty), "filledButShouldBeEmpty": false_fill, "inventedIds": invented,
        "calls": len(calls), "failedCalls": sum(1 for call in calls if "error" in call),
        "totalSeconds": round(sum(seconds), 2), "maxSeconds": max(seconds) if seconds else None,
        "errors": [{"field": index, "label": fields[index]["label"], "context": fields[index].get("context"),
                    "expected": item, "got": answers.get(index)} for index, item in truth.items() if answers.get(index) != item],
        "raw": calls,
    }
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({key: value for key, value in result.items() if key not in ("raw", "errors")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
