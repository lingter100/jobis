#!/bin/sh
# 저장소 Git hook 활성화 (clone 후 1회 실행)
# Windows: Git Bash에서 실행  →  sh scripts/setup-hooks.sh
set -e

root=$(git rev-parse --show-toplevel)
cd "$root"

git config core.hooksPath .githooks
chmod +x .githooks/* 2>/dev/null || true

echo "Git hook 활성화 완료 (core.hooksPath=.githooks)"
