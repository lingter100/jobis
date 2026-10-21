"""사용자가 보는 공고 품질 지표.  python -m collector.quality

매일 실행 보고서에 남기고 지난 보고서보다 크게 떨어지면 경고한다. 수집 건수는 그대로인데 화면에 보이는 공고·원문·문항이
줄어드는 고장(변환 규칙·사이트 구조 변경)은 출처별 수집 결과만으로는 보이지 않는다.
"""
import json
from collections import Counter
from datetime import date

from . import details

# 지난 보고서보다 이 비율 넘게 줄면 경고
DROP_RATE = 0.3


def snapshot(con, today=None):
    from app.job_postings import is_new, list_job_postings  # API 변환 규칙 그대로 센다
    today = today or date.today()
    items = list_job_postings(con, since=today)
    positions = [pos for p in items for pos in p["positions"]]
    ids = [pos["rowId"] for pos in positions]
    stored = details.get(con, ids)
    questions = details.get_questions(con, ids)
    types = Counter(p["companyType"] for p in items)
    new = [p for p in items if is_new(p, today)]
    return {
        # 오늘 처음 보았거나 직무가 더해진 공고 (다른 출처에서 먼저 본 공고는 빼고)
        "new_postings": len(new),
        "new_by_company_type": dict(Counter(p["companyType"] for p in new)),
        "new_examples": [f"{p['companyName']} | {p['title'][:40]}" for p in
                         sorted(new, key=lambda p: ("기타기업" == p["companyType"], p["companyName"]))[:10]],
        "postings": len(items),
        "positions": len(positions),
        "company_types": dict(types),
        "classified_rate": round(1 - types.get("기타기업", 0) / len(items), 3) if items else 0,
        "with_original": sum(1 for i in ids if stored.get(i, (None,))[0] == "ok"),
        "with_questions": sum(1 for i in ids if questions.get(i)),
        "closed_early": sum(1 for p in items if "조기 마감" in (p.get("tags") or [])),
        "no_company_name": sum(1 for p in items if p["companyName"] == "회사명 미표기"),
    }


def drop_warnings(now, before):
    """지난 지표보다 크게 떨어진 항목."""
    if not before:
        return []
    out = []
    for key, label in [("postings", "진행 중 공고"), ("with_original", "원문 있는 직무"), ("with_questions", "문항 있는 직무")]:
        old, new = before.get(key) or 0, now.get(key) or 0
        if old >= 20 and new < old * (1 - DROP_RATE):
            out.append(f"{label} 급감: {old} → {new} (변환 규칙·사이트 구조 변경 의심)")
    return out


if __name__ == "__main__":
    print(json.dumps(snapshot(details.connect()), ensure_ascii=False, indent=1))
