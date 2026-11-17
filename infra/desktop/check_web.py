"""후속 검증의 시작·기준 기록 전에 실제 개발 웹 SHA를 대조한다."""

import sys
from release_state import check_web


if __name__ == "__main__":
    check_web(sys.argv[1])
