"""중앙 MySQL DDL 구조 검사. MySQL 실행 검증은 별도다."""
from pathlib import Path
import json
import re

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "docs/database"


def central_structure():
    """현재 DDL 표기만 검사한다. SQL 엔진의 구문·동작 검사는 아니다."""
    tables = {}
    counts = {}
    deferred = []
    for filename in ("server-schema.sql", "personal-schema.sql", "execution-schema.sql"):
        source = (DB / filename).read_text(encoding="utf-8")
        blocks = re.findall(r"CREATE TABLE (\w+) \((.*?)\n\) ENGINE", source, re.S)
        counts[filename] = len(blocks)
        for name, body in blocks:
            assert name not in tables, f"duplicate table: {name}"
            cols = dict(re.findall(r"^\s+(\w+)\s+((?:BIGINT|SMALLINT|INT|BOOLEAN|CHAR|VARCHAR|TEXT|MEDIUMTEXT|DATETIME|DATE|JSON|DECIMAL|VARBINARY)(?:\([\d, ]+\))?)", body, re.M))
            tables[name] = (body, cols, filename)
        deferred.extend(re.findall(r"ALTER TABLE (\w+)\s+(.*?);", source, re.S))
    # 생성 순환을 피하려고 뒤에서 추가한 FK도 같은 검사에 포함한다.
    for name, alteration in deferred:
        assert name in tables, name
        body, cols, filename = tables[name]
        tables[name] = (body + "\n" + alteration, cols, filename)
    checks = 0
    for name, (body, cols, filename) in tables.items():
        assert "PRIMARY KEY" in body, name
        if filename != "server-schema.sql":
            assert cols.get("member_id") == "BIGINT", name
        for child, parent, target in re.findall(r"FOREIGN KEY \(([^)]+)\)\s+REFERENCES (\w+) \(([^)]+)\)", body):
            cc, pp = [x.strip() for x in child.split(",")], [x.strip() for x in target.split(",")]
            assert parent in tables and len(cc) == len(pp), (name, parent)
            for c, p in zip(cc, pp):
                assert c in cols and p in tables[parent][1], (name, c, parent, p)
                assert cols[c] == tables[parent][1][p], (name, c, parent, p, "type")
            # 개인·실행 테이블끼리의 관계는 소유자 복합 키로 묶는다.
            # 회원 소유가 아닌 공통·운영 테이블(server-schema.sql)을 참조할 때는 예외다.
            if filename != "server-schema.sql" and tables[parent][2] != "server-schema.sql":
                assert cc[0] == pp[0] == "member_id", (name, parent, "owner")
            checks += 1
    assert "applicant_stat_contribution" not in tables
    for name in ("job_posting",):
        assert tables[name][1]["source_posting_key"] == "VARBINARY(1500)", name
    assert "UNIQUE (approval_id)" in tables["submission_record"][0]
    assert "FOREIGN KEY (member_id, application_id, run_id, payload_id, approval_id)" in tables["submission_record"][0]
    assert "execution_device" not in tables
    assert "device_id" not in tables["submission_approval"][1] and "device_id" not in tables["application_run"][1]
    # 경험 본문은 암호문 컬럼으로만 둔다 (ADR-0161)
    assert tables["experience"][1]["result_enc"] == "MEDIUMTEXT"
    assert "content" not in tables["experience"][1] and "result" not in tables["experience"][1]
    assert "source_file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin," in tables["experience"][0]
    return {"tables": counts, "foreign_keys_checked": checks, "mysql_runtime": "NOT_RUN"}


if __name__ == "__main__":
    print(json.dumps({"central_structure": central_structure()}, indent=2))
