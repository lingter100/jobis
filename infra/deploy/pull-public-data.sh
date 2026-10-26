#!/usr/bin/env bash
# 기존 공유 공고만 환경별 SQLite로 내려받는다. 상시 AI 서비스에는 중앙 DB 비밀을 전달하지 않는다.
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source "$script_dir/lib.sh"
init_environment "${1:?사용법: pull-public-data.sh dev 또는 prod}"
release=$(readlink -f "$environment_dir/current")
[[ -f "$release/release.env" ]] || { printf '정상 배포 기록이 필요합니다.\n' >&2; exit 1; }
source_env="$env_root/prod.env"
[[ -r "$source_env" ]] || { printf '공유 공고 원본의 환경 파일이 필요합니다.\n' >&2; exit 1; }
ai_image=$(env_value AI_IMAGE "$release/release.env")
[[ "$ai_image" =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
volume="jobis-${target}_ai-data"
docker volume inspect "$volume" >/dev/null

# 이 일회성 프로세스만 DB에 연결한다. 세션을 READ ONLY로 설정하고 collector_*만 조회한다.
# 기존 pull 함수는 SQLite의 공고/동기화 기록만 바꾸며 개인 자료 표를 읽지 않는다.
docker run --rm --memory 1g --cpus 1 --security-opt no-new-privileges:true \
  --env-file "$source_env" --env COLLECTOR_DB_PATH=/app/data/jobs.db \
  --mount "type=volume,src=$volume,dst=/app/data" "$ai_image" python -c '
import json, os, ssl, sqlite3
import pymysql
from pathlib import Path
from collector import details, shared_db
operation = Path(os.environ["COLLECTOR_DB_PATH"]).parent / "collector_operations"
operation.mkdir(exist_ok=True)
guard = sqlite3.connect(operation / "operation-lock.db", timeout=0)
guard.execute("BEGIN IMMEDIATE")
if (operation / "owner.json").exists():
    raise SystemExit("서버 수집 작성자가 활성화된 DB입니다. 공유 DB pull로 덮어쓸 수 없습니다.")
remote = pymysql.connect(host=os.environ["MYSQL_HOST"], port=int(os.environ.get("MYSQL_PORT", "3306")),
    user=os.environ["MYSQL_USER"], password=os.environ["MYSQL_PASSWORD"], database=os.environ["MYSQL_DATABASE"],
    charset="utf8mb4", ssl=ssl.create_default_context(), connect_timeout=15, read_timeout=600)
local = details.connect()
try:
    with remote.cursor() as cursor:
        cursor.execute("SET SESSION TRANSACTION READ ONLY")
        cursor.execute("SELECT @@transaction_read_only")
        assert cursor.fetchone()[0] == 1
    result = shared_db.pull(local, remote)
    result["local_postings"] = local.execute("SELECT COUNT(*) FROM postings").fetchone()[0]
    print(json.dumps(result, ensure_ascii=False))
finally:
    remote.close()
    local.close()
    guard.rollback()
    guard.close()
'
