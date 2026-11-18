"""한 번에 채우기 평가.

지원서 칸과 지원자 이력을 화면 묶음 단위로 모델에 주고, 칸마다 넣을 것(이력 항목 id, 선택지 글자, 또는 비움)을 받아 정답과 비교한다.
실제 지원서에는 아무것도 넣지 않는다.

조건
- text:        칸 목록(이름·묶음·종류·선택지)만 준다.
- text_image:  칸 목록과 그 구간의 화면 그림을 함께 준다.
- image_marks: 칸 이름·묶음·선택지를 숨기고, 칸 자리에 번호를 그린 화면 그림만 준다(그림에서 칸을 읽어야 한다).

usage:
  python eval_tasks.py --tasks tasks.json --screens DIR --endpoint http://127.0.0.1:8000/v1 --model NAME \
      --condition text --out result.json [--limit-tasks N] [--workers 8]
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import re
import time
import urllib.request
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SYSTEM = (
    "너는 채용 지원서의 칸에 지원자의 이력을 짝짓는 도우미다. 칸마다 넣을 것을 하나 정한다.\n"
    "- 글자를 적는 칸: 넣을 이력 항목의 id를 적는다(예: \"EDU1.school\").\n"
    "- 선택지가 있는 칸: 선택지 중 하나를 글자 그대로 적는다.\n"
    "- 체크 칸: \"체크\" 또는 \"비움\"을 적는다.\n"
    "- 이력에 맞는 것이 없으면 null을 적는다. 값을 지어내지 않는다.\n"
    "같은 묶음이 여러 번 나오면 이력에 적힌 순서대로 첫 번째 묶음에 첫 번째 이력, 두 번째 묶음에 두 번째 이력을 넣는다. "
    "넣을 이력이 더 없으면 그 묶음의 칸은 모두 null이다. 묶음 이름(고등학교, 대학교, 대학원, 직장경력 등)에 맞는 종류의 이력만 넣는다. 답은 JSON 하나만 낸다."
)
KIND = {"text": "글자", "textarea": "긴 글", "search": "검색해서 고르기", "select": "고르기", "radio": "하나 고르기", "checkbox": "체크", "file": "파일"}


def chunks(fields: list[dict], size: int):
    # 같은 묶음(고등학교, 대학교, 직장경력 …)은 한 요청에 함께 보낸다. 묶음 중간에서 자르면 몇 번째 묶음인지 알 수 없다.
    groups: "OrderedDict[tuple, list[dict]]" = OrderedDict()
    order = 0
    last = None
    for field in fields:
        key = (field.get("context") or "").split(" ")[0]
        if key != last:
            order += 1
            last = key
        groups.setdefault((order, key), []).append(field)
    batch: list[dict] = []
    for group in groups.values():
        if batch and len(batch) + len(group) > size:
            yield batch
            batch = []
        batch += group
        while len(batch) > size * 3:
            yield batch[: size * 3]
            batch = batch[size * 3:]
    if batch:
        yield batch


def field_line(field: dict, hide: bool) -> str:
    kind = KIND.get(field["kind"], field["kind"])
    if hide:
        return f"#{field['n']} | {kind}"
    parts = [f"#{field['n']}", field.get("context") or "-", field.get("label") or "(이름 없음)", kind]
    if field.get("required"):
        parts.append("필수")
    if field["kind"] == "checkbox":
        parts.append("선택지: 체크, 비움")
    elif field.get("options"):
        parts.append("선택지: " + " / ".join(field["options"][:40]))
    return " | ".join(parts)


def crop(screen: Path, batch: list[dict], marks: bool, max_height: int = 2600):
    from PIL import Image, ImageDraw  # 그림 조건에서만 필요하다

    image = Image.open(screen).convert("RGB")
    ys = [field["box"]["y"] for field in batch if field.get("box")]
    if not ys:
        return None
    top = max(0, min(ys) - 160)
    bottom = min(image.height, max(field["box"]["y"] + field["box"]["h"] for field in batch if field.get("box")) + 220)
    bottom = min(bottom, top + max_height)
    part = image.crop((0, top, image.width, bottom))
    if marks:
        draw = ImageDraw.Draw(part)
        for field in batch:
            box = field.get("box")
            if not box or not (top <= box["y"] <= bottom):
                continue
            x, y = box["x"], box["y"] - top
            draw.rectangle((x, y, x + max(box["w"], 24), y + max(box["h"], 18)), outline=(220, 0, 0), width=2)
            draw.rectangle((max(0, x - 46), y, max(0, x - 46) + 44, y + 18), fill=(220, 0, 0))
            draw.text((max(0, x - 46) + 3, y + 3), f"#{field['n']}", fill=(255, 255, 255))
    buffer = io.BytesIO()
    part.save(buffer, format="JPEG", quality=85)
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def ask(endpoint: str, model: str, content, max_tokens: int, timeout: int, system=None):
    body = json.dumps({"model": model, "temperature": 0, "max_tokens": max_tokens,
                       "messages": [{"role": "system", "content": system or SYSTEM}, {"role": "user", "content": content}]}).encode("utf-8")
    request = urllib.request.Request(endpoint.rstrip("/") + "/chat/completions", data=body, headers={"Content-Type": "application/json"})
    started = time.time()
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.loads(response.read().decode("utf-8"))
    return payload["choices"][0]["message"]["content"], time.time() - started, payload.get("usage", {})


def parse(text: str) -> dict:
    match = re.search(r"\{.*\}", text or "", re.S)
    if not match:
        return {}
    try:
        value = json.loads(match.group(0))
    except json.JSONDecodeError:
        return {}
    return value if isinstance(value, dict) else {}


def norm(value) -> str:
    return re.sub(r"\s+", " ", str(value)).strip()


def grade(truth: dict, answer, values: dict) -> str:
    """correct | wrong(다른 것을 넣음) | missed(넣어야 하는데 비움) | overfill(비워야 하는데 넣음)

    답은 이력 id로 해도 되고 그 id가 가리키는 값을 그대로 적어도 된다. 칸에 들어가는 내용이 같기 때문이다.
    체크 칸의 "비움"은 비워 둔 것으로 본다.
    """
    text = "" if answer is None else norm(answer)
    empty = text in ("", "null", "없음", "비움")
    if truth["type"] == "empty":
        return "correct" if empty else "overfill"
    if truth["type"] == "item":
        if empty:
            return "missed"
        return "correct" if text in truth["accept"] or any(item in values and text == norm(values[item]) for item in truth["accept"]) else "wrong"
    if norm(truth["value"]) == "비움":
        return "correct" if empty else "wrong"
    if empty:
        return "missed"
    return "correct" if text == norm(truth["value"]) or text == truth.get("source") else "wrong"


def run_task(task: dict, args) -> dict:
    hide = args.condition == "image_marks"
    resume = "[이력]\n" + "\n".join(item["line"] for item in task["items"])
    known = {item["id"] for item in task["items"]}
    values = {item["id"]: item["value"] for item in task["items"]}
    answers, calls = {}, []
    for batch in chunks(task["fields"], args.chunk):
        scored = [field for field in batch if field["kind"] != "file"]
        if not any(str(field["n"]) in task["truth"] for field in scored):
            continue  # 채점할 칸이 없는 묶음은 묻지 않는다
        text = (resume + "\n\n[지원서 칸]\n" + "\n".join(field_line(field, hide) for field in scored) +
                ("\n\n칸 이름은 그림에서 읽으세요. 그림의 빨간 번호가 칸 번호입니다." if hide else "") +
                "\n\n형식: {\"#번호\": \"이력 id 또는 선택지\" 또는 null}. 위 칸 번호를 모두 포함하세요.")
        content = text
        if args.condition != "text":
            picture = crop(args.screens / task["screen"], scored, marks=hide)
            if picture:
                content = [{"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + picture}}, {"type": "text", "text": text}]
        try:
            reply, seconds, usage = ask(args.endpoint, args.model, content, args.max_tokens, args.timeout)
        except Exception as error:  # 한 묶음이 실패해도 나머지를 잰다
            calls.append({"fields": [field["n"] for field in scored], "error": str(error)[:300]})
            continue
        parsed = parse(reply)
        numbers = {field["n"] for field in scored}
        for key, value in parsed.items():
            digits = re.sub(r"\D", "", str(key))
            if digits and int(digits) in numbers:
                answers[int(digits)] = value if isinstance(value, str) else None
        calls.append({"fields": sorted(numbers), "seconds": round(seconds, 2), "usage": usage, "parsed": len(parsed), "reply": reply})
    kinds = {field["n"]: field["kind"] for field in task["fields"]}
    rows = []
    asked = {n for call in calls if "error" not in call for n in call["fields"]}
    for key, truth in task["truth"].items():
        n = int(key)
        if kinds.get(n) == "file":
            continue
        answer = answers.get(n)
        result = grade(truth, answer, values) if n in asked else "failed_call"
        invented = (truth["type"] != "option" and answer is not None and norm(answer) not in known and norm(answer) not in {norm(v) for v in values.values()}
                    and norm(answer) not in ("null", "없음", "비움", "") and kinds[n] in ("text", "textarea", "search"))
        rows.append({"n": n, "kind": kinds[n], "truth": truth["type"], "result": result, "invented": bool(invented),
                     "answer": answer, "expected": truth.get("accept") or truth.get("value")})
    return {"id": task["id"], "site": task["site"], "frame": task["frame"], "split": task["split"], "applicant": task["applicant"], "rows": rows, "calls": calls}


def summarize(results: list[dict]) -> dict:
    def table(rows):
        total = len(rows)
        count = lambda name: sum(1 for row in rows if row["result"] == name)
        fill = [row for row in rows if row["truth"] != "empty"]
        empty = [row for row in rows if row["truth"] == "empty"]
        return {"scored": total, "correct": count("correct"), "accuracy": round(count("correct") / total, 4) if total else None,
                "fill_total": len(fill), "fill_correct": sum(1 for row in fill if row["result"] == "correct"),
                "fill_accuracy": round(sum(1 for row in fill if row["result"] == "correct") / len(fill), 4) if fill else None,
                "wrong": count("wrong"), "missed": count("missed"),
                "empty_total": len(empty), "overfill": count("overfill"), "invented": sum(1 for row in rows if row["invented"]), "failed_call": count("failed_call")}
    rows = [row for result in results for row in result["rows"]]
    out = {"all": table(rows)}
    for name, key in (("by_split", "split"), ("by_frame", "frame"), ("by_site", "site")):
        out[name] = {value: table([row for result in results if result[key] == value for row in result["rows"]]) for value in sorted({result[key] for result in results})}
    out["by_kind"] = {kind: table([row for row in rows if row["kind"] == kind]) for kind in sorted({row["kind"] for row in rows})}
    seconds = [call["seconds"] for result in results for call in result["calls"] if "seconds" in call]
    task_seconds = [sum(call.get("seconds", 0) for call in result["calls"]) for result in results]
    tokens = [call["usage"].get("prompt_tokens", 0) for result in results for call in result["calls"] if "usage" in call]
    out["time"] = {"calls": len(seconds), "call_mean": round(sum(seconds) / len(seconds), 2) if seconds else None, "call_max": max(seconds) if seconds else None,
                   "task_mean_sum": round(sum(task_seconds) / len(task_seconds), 2) if task_seconds else None,
                   "prompt_tokens_mean": round(sum(tokens) / len(tokens)) if tokens else None}
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--tasks", type=Path, required=True)
    parser.add_argument("--screens", type=Path, required=True)
    parser.add_argument("--endpoint", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--condition", choices=["text", "text_image", "image_marks"], default="text")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--chunk", type=int, default=20)
    parser.add_argument("--max-tokens", type=int, default=2500)
    parser.add_argument("--timeout", type=int, default=600)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--limit-tasks", type=int, default=0)
    parser.add_argument("--split", choices=["dev", "test", "all"], default="all")
    args = parser.parse_args()

    tasks = json.loads(args.tasks.read_text(encoding="utf-8"))
    if args.split != "all":
        tasks = [task for task in tasks if task["split"] == args.split]
    if args.limit_tasks:
        tasks = tasks[:: max(1, len(tasks) // args.limit_tasks)][: args.limit_tasks]
    started = time.time()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        results = list(pool.map(lambda task: run_task(task, args), tasks))
    summary = summarize(results)
    summary.update({"model": args.model, "condition": args.condition, "tasks": len(tasks), "chunk": args.chunk, "wall_seconds": round(time.time() - started, 1)})
    args.out.write_text(json.dumps({"summary": summary, "results": results}, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({key: value for key, value in summary.items() if key not in ("by_site",)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
