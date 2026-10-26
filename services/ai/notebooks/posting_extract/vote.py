"""한 공고에 여러 출력(run_teacher --n)이 있으면 서로 가장 많이 일치하는 출력 하나를 고른다 (EXP-0012).

Self-consistency(Wang et al. 2022)의 다수결을 구조화 출력에 맞춘 최소 베이즈 위험(MBR) 선택이다.
출력마다 compare_labels의 11개 항목이 다른 출력들과 몇 개나 같은지 더해 가장 큰 출력을 고른다(동점은 앞 번호).
항목별로 따로 다수결하지 않고 출력 하나를 통째로 고르므로 값과 근거가 서로 맞는 라벨이 유지된다.

python vote.py --labels IN.jsonl --out OUT.jsonl
"""
import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import compare_labels as CL  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    assert not a.out.exists(), "기존 파일을 덮어쓰지 않는다"
    groups = defaultdict(list)
    for line in a.labels.read_text(encoding="utf-8").split("\n"):
        if line.strip():
            r = json.loads(line)
            groups[r["id"]].append(r)
    picked, agree = 0, []
    with a.out.open("w", encoding="utf-8") as f:
        for rows in groups.values():
            ok = [r for r in rows if r.get("status") == "ok" and r.get("label")]
            if not ok:
                f.write(json.dumps(rows[-1], ensure_ascii=False) + "\n")
                continue
            fs = [CL.fields(r["label"]) for r in ok]
            scores = [sum(CL.same(fs[i][k], fs[j][k]) for j in range(len(ok)) if j != i for k in CL.FIELDS)
                      for i in range(len(ok))]
            best = max(range(len(ok)), key=lambda i: (scores[i], -i))
            rec = dict(ok[best])
            pairs = max(len(ok) - 1, 1) * len(CL.FIELDS)
            rec["vote"] = {"samples": len(rows), "ok": len(ok), "picked": rec.get("sample", best),
                           "agreement": round(scores[best] / pairs, 3)}
            agree.append(rec["vote"]["agreement"])
            picked += 1
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    print(f"[vote] 공고 {len(groups)}, 선택 {picked}, 평균 합의 {sum(agree) / max(len(agree), 1):.3f}", flush=True)


if __name__ == "__main__":
    main()
