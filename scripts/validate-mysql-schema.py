"""외부 연결이 차단된 새 시험 컨테이너에서 MySQL DDL/회귀를 검증한다."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
FILES = [
    "docs/database/server-schema.sql",
    "docs/database/personal-schema.sql",
    "docs/database/execution-schema.sql",
    "docs/database/tests/mysql-regression.sql",
]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--docker", default="docker")
    parser.add_argument("--container", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    prefix = [args.docker, "--context", "desktop-linux"]
    inspection = subprocess.run(
        prefix + ["inspect", args.container], capture_output=True, check=True
    )
    container = json.loads(inspection.stdout)[0]
    if (container["HostConfig"]["NetworkMode"] != "none"
            or container["HostConfig"]["PortBindings"]
            or container["Config"].get("Labels", {}).get("jobis.purpose") != "erd-regression"):
        raise RuntimeError("전용 label, network=none, 공개 포트 없음이 필요합니다.")
    command = prefix + ["exec", "-i", args.container, "mysql",
                        "--batch", "--default-character-set=utf8mb4",
                        "--show-warnings", "-uroot", "jobis_erd_test"]
    receipt = {"container_id": container["Id"], "image_id": container["Image"],
               "database": "jobis_erd_test", "files": [], "passed": False}

    def run(name, source):
        result = subprocess.run(command, input=source, capture_output=True)
        (args.output / f"{name}.stdout.log").write_bytes(result.stdout)
        (args.output / f"{name}.stderr.log").write_bytes(result.stderr)
        print(result.stdout.decode("utf-8", errors="replace"), end="")
        if result.returncode:
            print(result.stderr.decode("utf-8", errors="replace"), file=sys.stderr)
            raise RuntimeError(f"{name}: MySQL exit {result.returncode}")
        return result.stdout.decode("utf-8")

    try:
        preflight = run("00-preflight", b"""
SELECT VERSION() AS mysql_version, @@sql_mode AS sql_mode;
SELECT COUNT(*) AS existing_tables FROM information_schema.tables
WHERE table_schema=DATABASE();
""")
        if preflight.strip().splitlines()[-1] != "0":
            raise RuntimeError("기존 테이블이 있는 DB는 변경하지 않습니다.")
        if not any(mode in preflight for mode in ("STRICT_TRANS_TABLES", "STRICT_ALL_TABLES")):
            raise RuntimeError("STRICT 모드가 필요합니다.")
        receipt["preflight"] = preflight
        for number, relative in enumerate(FILES, start=1):
            source = (ROOT / relative).read_bytes()
            receipt["files"].append({
                "path": relative, "sha256": hashlib.sha256(source).hexdigest()
            })
            output = run(f"{number:02d}-{Path(relative).stem}",
                         b"SET SESSION time_zone='+00:00';\n" + source)
            if relative.endswith("mysql-regression.sql") and "PASS" not in output:
                raise RuntimeError("회귀 스크립트의 PASS 결과가 없습니다.")
        verification = run("05-verification", b"""
SELECT COUNT(*) AS table_count FROM information_schema.tables WHERE table_schema=DATABASE();
SELECT COUNT(*) AS foreign_key_count FROM information_schema.referential_constraints
WHERE constraint_schema=DATABASE();
SELECT COUNT(*) AS remaining_member_fixtures FROM app_member;
SELECT COUNT(*) AS remaining_test_procedures FROM information_schema.routines
WHERE routine_schema=DATABASE() AND routine_name LIKE 'jobis_test_%';
""")
        values = verification.strip().splitlines()
        if values != ["table_count", "81", "foreign_key_count", "117",
                      "remaining_member_fixtures", "0", "remaining_test_procedures", "0"]:
            raise RuntimeError(f"예상하지 않은 검증 결과: {verification}")
        receipt["verification"] = verification
        receipt["passed"] = True
    finally:
        (args.output / "receipt.json").write_text(
            json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("MYSQL_SCHEMA_REGRESSION_PASS")


if __name__ == "__main__":
    main()
