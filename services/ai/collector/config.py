"""설정과 비밀값 로드. 환경 변수를 먼저 보고, 없으면 저장소 루트의 .env 에서 읽는다."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # services/ai
REPO_ROOT = ROOT.parent.parent
USER_AGENT = "B103JobCollector/0.1 (job posting calendar; low-rate; respects robots.txt)"
MIN_INTERVAL_SEC = 1.0  # 같은 호스트에 대한 최소 요청 간격


class MissingKey(RuntimeError):
    """출처에 필요한 API 키가 없다. 조용히 0건으로 넘기지 않고 실패로 남기기 위해 따로 둔다."""


def load_env() -> dict:
    env = {}
    p = REPO_ROOT / ".env"
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip()
    env.update({k: v for k, v in os.environ.items() if v})
    return env


DB_PATH = Path(load_env().get("COLLECTOR_DB_PATH") or ROOT / "data" / "jobs.db")


def require_key(name: str) -> str:
    value = load_env().get(name)
    if not value:
        raise MissingKey(f"{name}가 없습니다. 저장소 루트 .env에 키를 넣어야 이 출처를 수집합니다.")
    return value
