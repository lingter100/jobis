"""로컬 공고 DB의 자료 수량을 읽기 전용으로 집계한다. 모델 평가는 하지 않는다."""

import argparse
import hashlib
import json
import sqlite3
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path


def audit(path: Path) -> dict:
    path = path.resolve(strict=True)
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    con = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    try:
        con.execute("BEGIN")
        tables = {row[0] for row in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        postings = list(con.execute("SELECT * FROM postings"))
        details = list(con.execute("SELECT * FROM posting_details"))
        question_rows = list(con.execute("SELECT questions FROM posting_questions"))
    finally:
        con.close()

    raw = [json.loads(row["raw"]) for row in postings]
    question_lists = [json.loads(row["questions"]) for row in question_rows]
    questions = [q for group in question_lists for q in group]
    normalized = Counter(" ".join(q["question"].split()).lower() for q in questions)

    def span(rows: list, key: str) -> dict:
        values = sorted(row[key] for row in rows if row[key])
        return {
            "present": len(values),
            "missing": len(rows) - len(values),
            "min": values[0] if values else None,
            "max": values[-1] if values else None,
        }

    after = hashlib.sha256(path.read_bytes()).hexdigest()
    return {
        "checked_at": datetime.now(timezone(timedelta(hours=9))).isoformat(),
        "scope": "local_collector_db_only",
        "database": path.name,
        "database_sha256_before": before,
        "database_sha256_after": after,
        "database_bytes_unchanged": before == after,
        "read_only": True,
        "postings": {
            "count": len(postings),
            "sources": dict(Counter(row["source"] for row in postings)),
            "distinct_org_strings": len({row["org"] for row in postings}),
            "first_seen": span(postings, "first_seen"),
            "last_seen": span(postings, "last_seen"),
            "changed_at": span(postings, "changed_at"),
            "posted_date_column": span(postings, "posted_date"),
            "due_date_column": span(postings, "due_date"),
            "raw_status_codes": dict(Counter((row.get("status") or {}).get("code") for row in raw)),
            "raw_started_at_1970_sentinel": sum(str(row.get("startedAt", "")).startswith("1970") for row in raw),
            "raw_ended_at_9999_sentinel": sum(str(row.get("endedAt", "")).startswith("9999") for row in raw),
            "career_level_tags_nonexclusive": dict(Counter(level for row in raw for level in row.get("jobLevels", []))),
        },
        "details": {
            "rows": len(details),
            "statuses": dict(Counter(row["status"] for row in details)),
            "versions": dict(Counter(row["version"] for row in details)),
            "fetched_at": span(details, "fetched_at"),
        },
        "questions": {
            "rows_including_empty_arrays": len(question_rows),
            "postings_with_nonempty_questions": sum(bool(q) for q in question_lists),
            "instances": len(questions),
            "unique_whitespace_case_normalized": len(normalized),
            "positive_max_length": sum(q.get("maxLength", 0) > 0 for q in questions),
            "unique_question_frequency_histogram": dict(sorted(Counter(normalized.values()).items())),
            "semantic_deduplication_done": False,
        },
        "posting_attachments_table_present": "posting_attachments" in tables,
        "limitations": [
            "이 결과는 공유 MySQL이나 모든 팀원의 파일을 조사한 수량이 아니다.",
            "posted_date는 랠릿 startedAt에서 복사되므로 게시일 의미가 검증되지 않았다.",
            "HIRING은 수집 시 원문 상태이며 고용주의 현재 모집 의사를 독립 확인하지 않았다.",
            "문항 행은 입력 자료이며 검수된 답안·학습 쌍 수량이 아니다.",
            "본문 ok는 수집 상태이며 문항·날짜·직무 분류의 정답률이 아니다.",
            "자료 출처의 학습 이용 조건은 이 집계로 검증하지 않는다.",
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    args = parser.parse_args()
    print(json.dumps(audit(args.database), ensure_ascii=False, indent=2))
