"""수집 문제 알림. COLLECTOR_ALERT_WEBHOOK(팀 Mattermost·Slack의 Incoming Webhook 주소)이 있으면 그리로 보낸다.

조용한 실패를 막기 위한 것이다: 출처가 실패하거나 갑자기 0건이 되거나, 매일 실행이 멈춰도 아무도 모르는 일.
주소가 없으면 화면(로그)에만 남긴다.
"""
import httpx

from .config import load_env
from .diagnostics import error_summary


def send(title: str, lines: list[str]) -> bool:
    text = f"**[공고 수집] {title}**\n" + "\n".join(f"- {line}" for line in lines)
    print(text, flush=True)
    url = load_env().get("COLLECTOR_ALERT_WEBHOOK")
    if not url:
        return False
    try:
        # Mattermost·Slack 모두 {"text": ...} 형식을 받는다
        httpx.post(url, json={"text": text}, timeout=10).raise_for_status()
        return True
    except httpx.HTTPError as e:
        print(f"알림 보내기 실패: {error_summary(e)}", flush=True)
        return False
