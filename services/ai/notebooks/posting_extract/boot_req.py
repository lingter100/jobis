"""자격요건·우대사항 F1(마이크로)의 두 모델 차이와 공고 단위 짝 부트스트랩 95% 구간. EXP-0051.

GOLD_DIR=gold_req python boot_req.py <모델 A 라벨> <모델 B 라벨> [<A> <B> ...]
- 일치 규칙은 score_req.py와 같다. 공고를 복원 추출(1만 번, 시드 0)해 F1(A) - F1(B)를 낸다.
"""
import os
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import score_req as SR  # noqa: E402

FIELDS = ("requirements", "preferred")


def per_item(gold, rows):
    out = {}
    for i, g in gold.items():
        r = rows.get(i)
        label = r.get("label") if r and r.get("status") == "ok" else None
        jobs = (label or {}).get("jobs") or []
        out[i] = {}
        for field in FIELDS:
            gk = [SR.key(x) for x in g.get(field) or [] if SR.key(x)]
            pk = [x for j in jobs for x in SR.known(j.get(field))]
            out[i][field] = (SR.match(gk, pk), len(gk), len(pk))
    return out


def f1(items, ids, field):
    tp = sum(items[i][field][0] for i in ids)
    ng = sum(items[i][field][1] for i in ids)
    npred = sum(items[i][field][2] for i in ids)
    p = tp / npred if npred else 0.0
    r = tp / ng if ng else 0.0
    return 2 * p * r / (p + r) if p + r else 0.0


def main():
    gold = {}
    for p in sorted((HERE / os.environ.get("GOLD_DIR", "gold_req")).glob("req_[A-F].jsonl")):
        gold.update(SR.load(p))
    ids = list(gold)
    args = sys.argv[1:]
    for a, b in zip(args[::2], args[1::2]):
        A, B = per_item(gold, SR.load(a)), per_item(gold, SR.load(b))
        for field in FIELDS:
            d = f1(A, ids, field) - f1(B, ids, field)
            rng = random.Random(0)
            bs = []
            for _ in range(10000):
                s = [rng.choice(ids) for _ in ids]
                bs.append(f1(A, s, field) - f1(B, s, field))
            bs.sort()
            print(f"{Path(a).stem} - {Path(b).stem} {field}: {d:+.3f} 95% [{bs[250]:+.3f}, {bs[9750]:+.3f}]")


if __name__ == "__main__":
    main()
