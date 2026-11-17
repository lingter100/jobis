"""마지막 전체 검증 이후 순수 문서만 바뀐 개발 빌드의 배포를 생략한다."""

import argparse
from pathlib import Path
import re
import subprocess


ROOT = Path(__file__).resolve().parents[2]
ROOT_DOCUMENTS = {"README.md", "AGENTS.md", "CLAUDE.md", "CONTRIBUTING.md"}


def change_scope(base: str, revision: str, branch: str, repo: Path = ROOT) -> str:
    # 운영·최초 실행·알 수 없는 기준은 전체 실행한다. 빈 diff도 수동 재실행을 보존한다.
    if branch != "develop" or not all(re.fullmatch(r"[0-9a-f]{40}", sha or "") for sha in (base, revision)):
        return "run"
    try:
        subprocess.run(
            ["git", "merge-base", "--is-ancestor", base, revision], cwd=repo,
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        # 이름 변경의 양쪽 경로와 삭제를 모두 포함한다. 줄바꿈이 든 경로도 분리하지 않는다.
        output = subprocess.check_output(
            ["git", "diff", "--no-renames", "--name-only", "-z", base, revision, "--"],
            cwd=repo, stderr=subprocess.DEVNULL,
        )
        paths = output.decode("utf-8").rstrip("\0").split("\0") if output else []
    except (OSError, UnicodeError, subprocess.CalledProcessError):
        return "run"
    documents_only = paths and all(
        path in ROOT_DOCUMENTS or (path.startswith("docs/") and path.endswith(".md"))
        for path in paths
    )
    return "skip" if documents_only else "run"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--branch", required=True)
    args = parser.parse_args()
    print(change_scope(args.base, args.revision, args.branch))


if __name__ == "__main__":
    main()
