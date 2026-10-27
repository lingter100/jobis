"""검수 정답(학습 세트 공고)으로 교사 라벨을 고쳐 학습 라벨을 만든다 (EXP-0033).

python make_gold_train.py --gold gold_tg.jsonl --base LABELS.jsonl --manifest MANIFEST.jsonl --out OUT_DIR
- OUT/gold.jsonl: 정답 공고마다 교사 라벨을 바탕으로 정답 값(11개 항목·자격요건·우대사항·문항)을 덮어쓴 라벨
- OUT/base_wo_gold.jsonl: 교사 라벨에서 정답 공고를 뺀 나머지 (같은 공고가 두 번 학습되지 않게)
정답 값이 교사 값과 같으면 교사 사실(근거 포함)을 그대로 둔다. 다르면 원문에서 그 값이 들어 있는 줄을 찾아 근거로 붙이고,
못 찾으면 이미지 공고는 이미지 근거, 텍스트 공고는 값 자체를 인용으로 쓴다. 정답 파일은 Git에 넣지 않는다.
"""
import argparse
import copy
import json
import re
from collections import Counter
from pathlib import Path

from extract_v32 import prepare

SPACE = re.compile(r"\s+")


def norm(v):
    return SPACE.sub("", str(v)).lower() if v is not None else None


def load(path):
    return [json.loads(line) for line in Path(path).read_text(encoding="utf-8").split("\n") if line.strip()]


class Builder:
    def __init__(self, label, item):
        self.label = copy.deepcopy(label)
        self.text = prepare(item).get("text") or ""
        self.image = bool(item.get("tiles"))
        self.next_id = len(self.label["evidence"]) + 1
        self.counts = Counter()

    def evidence(self, value):
        """값이 든 원문 줄(최대 120자)을 근거로 더하고 id를 돌려준다."""
        value = str(value)
        quote, kind = value[:120], "image" if self.image else "text"
        for line in self.text.split("\n"):
            i = line.find(value)
            if i >= 0:
                s = max(0, min(i, len(line) - 120))
                quote, kind = line[s:s + 120].strip(), "text"
                break
        eid = f"g{self.next_id}"
        self.next_id += 1
        self.label["evidence"].append({"id": eid, "kind": kind, "document_id": None, "start": None, "end": None,
                                       "quote": quote, "verified": kind == "text" and quote in self.text})
        return eid

    def fact(self, old, gold):
        """정답 {state, value} → 사실. 교사와 같으면 교사 사실을 그대로 쓴다."""
        g_state, g_value = (gold or {}).get("state", "not_stated"), (gold or {}).get("value")
        if g_state != "known" or g_value is None:
            if old and old.get("state") != "known":
                return old
            self.counts["fact_changed"] += 1
            return {"value": None, "state": g_state if g_state != "known" else "not_stated", "evidence_ids": []}
        if old and old.get("state") == "known" and norm(old.get("value")) == norm(g_value):
            return old
        self.counts["fact_changed"] += 1
        return {"value": g_value, "state": "known", "evidence_ids": [self.evidence(g_value)]}

    def facts(self, old_list, gold_list):
        """문장 목록. 교사 문장 중 정답과 같은 것은 그대로 두고, 나머지는 정답 문장으로 바꾼다."""
        old_by = {norm(f.get("value")): f for f in old_list or [] if f.get("state") == "known"}
        out = [old_by.get(norm(v)) or self.fact(None, {"state": "known", "value": v}) for v in gold_list]
        if len(out) != len(old_list or []) or any(o is not f for o, f in zip(out, old_list or [])):
            self.counts["list_changed"] += 1
        return out


def build(label, item, gold):
    b = Builder(label, item)
    lb = b.label
    for key in ("title", "company_name", "application_url"):
        lb[key] = b.fact(lb.get(key), gold.get(key))
    lb["start"]["raw"] = b.fact(lb["start"]["raw"], gold.get("start_raw"))
    lb["end"]["raw"] = b.fact(lb["end"]["raw"], gold.get("end_raw"))
    lb["end"]["precision"] = gold.get("end_precision") or lb["end"]["precision"]
    old_jobs, gold_jobs = lb.get("jobs") or [], gold.get("jobs") or []
    if len(old_jobs) != len(gold_jobs):
        b.counts["jobs_count_changed"] += 1
    empty = {"value": None, "state": "not_stated", "evidence_ids": []}
    jobs = []
    for i, gj in enumerate(gold_jobs):
        oj = old_jobs[i] if i < len(old_jobs) else {}
        job = {k: b.fact(oj.get(k), gj.get(k)) for k in ("name", "career_level", "employment_type", "location")}
        job["headcount"] = oj.get("headcount") or empty
        if len(gold_jobs) == 1:  # 자격요건·우대사항 정답은 공고 단위라 직무가 하나일 때만 덮어쓴다
            job["requirements"] = b.facts([f for j in old_jobs for f in j.get("requirements") or []], gold.get("requirements") or [])
            job["preferred"] = b.facts([f for j in old_jobs for f in j.get("preferred") or []], gold.get("preferred") or [])
        else:
            job["requirements"], job["preferred"] = oj.get("requirements") or [], oj.get("preferred") or []
        jobs.append(job)
    lb["jobs"] = jobs
    if gold.get("questions_status") == "stated":
        items = []
        for n, q in enumerate(gold.get("questions") or [], 1):
            ml = q.get("max_length")
            items.append({"order": {"value": n, "state": "known", "evidence_ids": []},
                          "text": b.fact(None, {"state": "known", "value": q["text"]}),
                          "max_length": b.fact(None, {"state": "known", "value": ml}) if ml else empty,
                          "length_unit": empty, "count_spaces": empty})
        for it in items:  # 순서는 문항 문장과 같은 근거를 쓴다
            it["order"]["evidence_ids"] = it["text"]["evidence_ids"]
        lb["questions"] = {"status": "complete", "items": items}
        b.counts["questions_set"] += 1
    elif gold.get("questions_status") == "not_stated":
        lb["questions"] = {"status": "complete", "items": []}
    return lb, b.counts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gold", type=Path, required=True)
    ap.add_argument("--base", type=Path, required=True)
    ap.add_argument("--manifest", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    gold = {g["id"]: g for g in load(a.gold)}
    items = {it["id"]: it for it in load(a.manifest)}
    base = {}
    for r in load(a.base):
        if r.get("status") == "ok":
            base[r["id"]] = r  # 같은 id는 마지막 성공 행
    a.out.mkdir(parents=True, exist_ok=True)
    total = Counter()
    with (a.out / "gold.jsonl").open("w", encoding="utf-8") as f:
        for gid, g in gold.items():
            r = base.get(gid)
            if not r or gid not in items:
                total["missing_base"] += 1
                continue
            label, counts = build(r["label"], items[gid], g)
            total.update(counts)
            total["written"] += 1
            ev = len(label["evidence"])
            f.write(json.dumps({**{k: r[k] for k in ("id", "split", "model", "prompt_version") if k in r},
                                "status": "ok", "source_label": "gold_corrected", "label": label,
                                "stats": {"evidence": ev, "invalid": 0}}, ensure_ascii=False) + "\n")
    with (a.out / "base_wo_gold.jsonl").open("w", encoding="utf-8") as f:
        for gid, r in base.items():
            if gid not in gold:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
                total["base_kept"] += 1
    print(json.dumps(dict(total), ensure_ascii=False))


if __name__ == "__main__":
    main()
