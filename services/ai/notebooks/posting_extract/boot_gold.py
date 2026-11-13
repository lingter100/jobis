"""검수 정답 대비 두 모델의 엄격 정확도 차이와 공고 단위 짝 부트스트랩 95% 구간. EXP-0033·0051.

GOLD_DIR=gold_v23 python boot_gold.py <모델 A 라벨> <모델 B 라벨> [<A> <B> ...]
- 공고마다 맞힌 항목 수를 세고, 공고를 복원 추출(1만 번, 시드 0)해 (A - B) / 전체 항목 수를 낸다.
- 구간은 정답 파일을 읽는 순서에 따라 조금 달라질 수 있다(같은 시드라도 표본 순서가 바뀜).
"""
import os
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import compare_labels as CL  # noqa: E402
import score_gold as SG  # noqa: E402


def per_item(path, gf):
    rows = {r["id"]: r for r in SG.load(Path(path)).values()}
    out = {}
    for i, g in gf.items():
        r = rows.get(i)
        pf = CL.fields(r["label"]) if r and r.get("status") == "ok" and r.get("label") else None
        out[i] = sum(bool(pf) and CL.same(g[f], pf[f]) for f in CL.FIELDS)
    return out


def main():
    gold = {}
    for p in sorted((HERE / os.environ.get("GOLD_DIR", "gold_v23")).glob("gold_[A-F].jsonl")):
        gold.update(SG.load(p))
    gf = {i: SG.gold_fields(g) for i, g in gold.items()}
    ids = list(gf)
    n = len(ids) * len(CL.FIELDS)
    args = sys.argv[1:]
    for a, b in zip(args[::2], args[1::2]):
        A, B = per_item(a, gf), per_item(b, gf)
        d = (sum(A.values()) - sum(B.values())) / n * 100
        rng = random.Random(0)
        bs = []
        for _ in range(10000):
            s = [rng.choice(ids) for _ in ids]
            bs.append((sum(A[i] for i in s) - sum(B[i] for i in s)) / n * 100)
        bs.sort()
        print(f"{Path(a).stem} - {Path(b).stem}: {d:+.2f}%p 95% [{bs[250]:+.2f}, {bs[9750]:+.2f}]")


if __name__ == "__main__":
    main()
