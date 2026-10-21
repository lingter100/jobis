"""매일 실행이 돌고 있는지 바깥에서 확인한다.  python -m collector.health

수집기 안의 경고는 수집기가 돌아야 나온다. 스케줄러가 멈추거나 PC가 꺼져 실행 자체가 없으면 아무도 모른다.
그래서 스케줄러가 이것을 매시간 따로 부르게 하고, 마지막 정상 보고서가 COLLECTOR_MAX_GAP_HOURS(기본 26시간)보다
오래되면 알린다. 같은 문제로 매시간 알리지 않도록 6시간에 한 번만 보낸다. 종료 코드 1 = 멈춤.
"""
import sys
import time
from datetime import datetime

from . import alert
from .config import load_env
from .daily import DATA, REPORTS

STATE = DATA / "health_last_alert.txt"
REALERT_HOURS = 6


def last_success():
    reports = [p for p in REPORTS.glob("run_*.md") if not p.stem.endswith("_FAILED")]
    return max((p.stat().st_mtime for p in reports), default=0)


def main():
    max_gap = float(load_env().get("COLLECTOR_MAX_GAP_HOURS") or 26)
    ts = last_success()
    gap_h = (time.time() - ts) / 3600 if ts else float("inf")
    msg = f"마지막 정상 실행: {datetime.fromtimestamp(ts):%m-%d %H:%M} ({gap_h:.1f}시간 전)" if ts else "정상 실행 기록 없음"
    print(msg)
    if gap_h <= max_gap:
        return 0
    try:
        last = float(STATE.read_text()) if STATE.exists() else 0
    except ValueError:
        last = 0
    if time.time() - last >= REALERT_HOURS * 3600:
        STATE.parent.mkdir(parents=True, exist_ok=True)
        STATE.write_text(str(time.time()))
        alert.send("매일 수집이 멈췄습니다", [msg, "수동 실행: cd services/ai && uv run python -m collector.daily"])
    return 1


if __name__ == "__main__":
    sys.exit(main())
