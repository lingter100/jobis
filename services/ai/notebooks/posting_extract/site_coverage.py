"""개발 사이트 공고 분석 커버리지 표본 측정 (EXP-0163 방법).

공개 목록에서 시드로 공고 N건을 뽑아 공고별 분석 API(/api/v1/job-postings/{id}/analysis)를 조회하고
직무별 상태(ok / pending 사유 / failed 사유)와 분석 출처(로컬·중앙)를 센다. 원문·결과 내용은 저장하지 않는다.

  python site_coverage.py --base https://<개발 사이트> --seed 20261108 --n 100 [--ids-out ids.json | --ids ids.json]
"""
import argparse
import json
import random
import time
from collections import Counter
from urllib.parse import quote

import requests

UA = {"User-Agent": "jobis-analysis-coverage/1.0"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--seed", type=int, default=20261108)
    ap.add_argument("--n", type=int, default=100)
    ap.add_argument("--ids", help="이전에 뽑은 공고 id 목록(같은 표본으로 전후 비교)")
    ap.add_argument("--ids-out", help="뽑은 공고 id 목록을 저장")
    a = ap.parse_args()
    s = requests.Session()
    if a.ids:
        with open(a.ids, encoding="utf-8") as f:
            ids = json.load(f)
    else:
        items = s.get(f"{a.base}/api/v1/job-postings", headers=UA, timeout=300).json()["items"]
        ids = sorted(random.Random(a.seed).sample([it["id"] for it in items], a.n))
        if a.ids_out:
            with open(a.ids_out, "w", encoding="utf-8") as f:
                json.dump(ids, f)
    states, versions, sources, postings_ok, secs = Counter(), Counter(), Counter(), 0, []
    for pid in ids:
        t0 = time.time()
        r = s.get(f"{a.base}/api/v1/job-postings/{quote(pid, safe='')}/analysis", headers=UA, timeout=120)
        secs.append(time.time() - t0)
        if r.status_code != 200:
            states[f"http_{r.status_code}"] += 1
            continue
        body = r.json()
        sources[body.get("analysisSource")] += 1
        any_ok = False
        for pos in body["positions"]:
            st = pos.get("status")
            key = st if st == "ok" else f"{st}:{pos.get('lookupState') or pos.get('error')}"
            states[key] += 1
            if st == "ok":
                any_ok = True
                versions[pos.get("postprocessVersion")] += 1
        postings_ok += any_ok
    total = sum(v for k, v in states.items() if not k.startswith("http_"))
    secs.sort()
    print(json.dumps({"postings": len(ids), "positions": total, "ok": states["ok"],
                      "ok_ratio": round(states["ok"] / total, 3) if total else None, "postings_with_ok": postings_ok,
                      "states": dict(states), "versions": dict(versions), "sources": dict(sources),
                      "sec_p50": round(secs[len(secs) // 2], 2), "sec_max": round(secs[-1], 2)},
                     ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
