"""두 라벨 파일을 항목별로 비교한다. 기준(--ref)은 32B 교사 또는 사람 검수 정답, 대상(--pred)은 학생 모델.

python compare_labels.py --ref labels_v3_32b_eval.jsonl --pred labels_v3_4b-sft_eval.jsonl [--manifest manifest_eval.jsonl]
출력: 전체·출처별·항목별 일치율, 기준에 없는 값을 지어낸 비율, 형식 실패율, 건당 처리 시간.
"""
import argparse
import json
import re
from collections import defaultdict
from pathlib import Path

FIELDS = ["title", "company_name", "start.raw", "end.raw", "end.precision", "application_url",
          "jobs.count", "jobs.name", "jobs.career_level", "jobs.employment_type", "jobs.location"]


def norm(value):
    if value is None:
        return None
    return re.sub(r"[\s·•\-_/()\[\]]+", "", str(value)).lower()


def fact(node):
    """Fact → (상태, 정규화 값). known이 아니면 값은 None."""
    if not isinstance(node, dict):
        return ("missing", None)
    return (node.get("state"), norm(node.get("value")) if node.get("state") == "known" else None)


def fields(label):
    out = {
        "title": fact(label["title"]), "company_name": fact(label["company_name"]),
        "start.raw": fact(label["start"]["raw"]), "end.raw": fact(label["end"]["raw"]),
        "end.precision": ("known", label["end"]["precision"]), "application_url": fact(label["application_url"]),
        "jobs.count": ("known", len(label["jobs"])),
    }
    for key in ("name", "career_level", "employment_type", "location"):
        out[f"jobs.{key}"] = ("known", tuple(sorted(str(fact(j[key])[1]) for j in label["jobs"])))
    return out


def same(ref, pred):
    """상태가 known이면 값까지, 아니면 둘 다 known이 아닌지만 본다."""
    if ref[0] == "known":
        return pred[0] == "known" and ref[1] == pred[1]
    return pred[0] != "known"


def load(path):
    rows = {}
    for line in filter(str.strip, Path(path).read_text(encoding="utf-8").split("\n")):
        r = json.loads(line)
        rows[r["id"]] = r
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref", type=Path, required=True)
    ap.add_argument("--pred", type=Path, required=True)
    ap.add_argument("--manifest", type=Path)
    a = ap.parse_args()
    ref, pred = load(a.ref), load(a.pred)
    source = {}
    if a.manifest:
        for line in filter(str.strip, a.manifest.read_text(encoding="utf-8").split("\n")):
            it = json.loads(line)
            source[it["id"]] = it["bucket"]

    ids = [i for i, r in ref.items() if r.get("status") == "ok"]
    per_field, per_source = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    invented = [0, 0]
    failed, secs = 0, []
    for i in ids:
        p = pred.get(i)
        if not p or p.get("status") != "ok":
            failed += 1
            for f in FIELDS:
                per_field[f][1] += 1
                per_source[source.get(i, "?")][1] += 1
            continue
        secs.append(p.get("sec_per_item") or 0)
        rf, pf = fields(ref[i]["label"]), fields(p["label"])
        for f in FIELDS:
            ok = same(rf[f], pf[f])
            per_field[f][0] += ok
            per_field[f][1] += 1
            per_source[source.get(i, "?")][0] += ok
            per_source[source.get(i, "?")][1] += 1
            if f not in ("end.precision", "jobs.count") and not f.startswith("jobs."):
                if rf[f][0] != "known":
                    invented[1] += 1
                    invented[0] += pf[f][0] == "known"

    total_ok = sum(v[0] for v in per_field.values())
    total = sum(v[1] for v in per_field.values())
    report = {
        "ref": str(a.ref), "pred": str(a.pred), "items": len(ids),
        "field_agreement": round(total_ok / max(total, 1), 4),
        "format_failed": failed,
        "invented_rate": round(invented[0] / max(invented[1], 1), 4),
        "sec_per_item_median": sorted(secs)[len(secs) // 2] if secs else None,
        "by_field": {f: round(v[0] / max(v[1], 1), 3) for f, v in per_field.items()},
        "by_source": {s: round(v[0] / max(v[1], 1), 3) for s, v in sorted(per_source.items())},
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
