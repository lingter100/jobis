"""GPU 작업자 토큰을 만들어 파일에만 저장하고 서버에 넣을 SHA-256 해시만 출력한다 (ADR-0147·0148).

토큰 원문은 화면·로그·Git에 남기지 않는다. 서버 관리자는 출력된 `<이름>_SHA256=<해시>` 한 줄만
개발 AI 비밀 설정(/etc/jobis/dev-ai.env)에 넣고 AI 컨테이너를 다시 시작한다.

  python worker_token.py nl        # ~/.jobis-workers/nl.token 생성, NL_WORKER_TOKEN_SHA256 출력
  python worker_token.py analysis  # ~/.jobis-workers/analysis.token, POSTING_ANALYSIS_WORKER_TOKEN_SHA256
  python worker_token.py nl --show-hash  # 이미 만든 토큰의 해시만 다시 출력
"""
import argparse
import hashlib
import os
import secrets
import sys
from pathlib import Path

NAMES = {"nl": "NL_WORKER_TOKEN_SHA256", "analysis": "POSTING_ANALYSIS_WORKER_TOKEN_SHA256"}
HOME = Path(os.environ.get("JOBIS_WORKER_HOME", Path.home() / ".jobis-workers"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("kind", choices=sorted(NAMES))
    ap.add_argument("--show-hash", action="store_true", help="새로 만들지 않고 기존 토큰의 해시만 출력")
    a = ap.parse_args()
    path = HOME / f"{a.kind}.token"
    if a.show_hash:
        if not path.exists():
            sys.exit(f"{path} 이 없다")
    elif path.exists():
        sys.exit(f"{path} 이 이미 있다. 교체하려면 파일을 지운 뒤 다시 실행하고 서버 해시도 바꾼다")
    else:
        HOME.mkdir(mode=0o700, exist_ok=True)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(secrets.token_urlsafe(48))
    token = path.read_text().strip()
    print(f"{NAMES[a.kind]}={hashlib.sha256(token.encode()).hexdigest()}")


if __name__ == "__main__":
    main()
