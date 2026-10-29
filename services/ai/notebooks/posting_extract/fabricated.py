"""검수 정답이 not_stated인 단일 항목에서 모델이 known 값을 낸 비율(지어낸 값) 계산. EXP-0016.

GOLD_DIR=gold_v23 python fabricated.py <라벨 파일>...
"""
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import compare_labels as CL  # noqa: E402
import score_gold as SG  # noqa: E402

SCALAR = ["title", "company_name", "start.raw", "end.raw", "application_url"]


def main():
    gold = {}
    for p in sorted((HERE / os.environ.get("GOLD_DIR", "gold_v23")).glob("gold_[A-F].jsonl")):
        gold.update({str(r["id"]): r for r in map(json.loads, p.read_text(encoding="utf-8").splitlines()) if r})
    for path in sys.argv[1:]:
        rows = {str(r["id"]): r for r in map(json.loads, Path(path).read_text(encoding="utf-8").splitlines())}
        n = fab = 0
        for i, g in gold.items():
            r = rows.get(i)
            if not (r and r.get("label")):
                continue
            gf, pf = SG.gold_fields(g), CL.fields(r["label"])
            for f in SCALAR:
                if gf[f][0] == "not_stated":
                    n += 1
                    fab += pf[f][0] == "known"
        print(Path(path).stem, f"정답 not_stated {n}개 중 known {fab}개 ({fab / max(n, 1):.1%})")


if __name__ == "__main__":
    main()
