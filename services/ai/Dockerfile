# syntax=docker/dockerfile:1
# 설치 단계(deps·test-deps·runtime-deps)를 코드 복사보다 앞에 둔다.
# 코드만 바뀐 빌드는 Chromium·의존성 설치 계층을 캐시에서 다시 쓴다(EXP-0182).
FROM ghcr.io/astral-sh/uv:0.9.5@sha256:f459f6f73a8c4ef5d69f4e6fbbdb8af751d6fa40ec34b39a1ab469acd6e289b7 AS uv
FROM python:3.12-slim-bookworm@sha256:6a0e06f5ba0b373d051aabd3fffb9b873f27f9a2a3a14bcbe37dee6f0e3bbc70 AS deps
COPY --from=uv /uv /uvx /usr/local/bin/
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PATH="/app/.venv/bin:$PATH"
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev

FROM deps AS test-deps
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen
# 합성 DOM/반복 입력 회귀도 실제 headless Chromium으로 검증한다.
RUN playwright install --with-deps chromium

FROM test-deps AS test
COPY app ./app
COPY collector ./collector
COPY scripts ./scripts
# PC가 사용하는 실제 직렬화기와 Python 계약을 같은 fixture로 대조한다.
# CI는 저장소의 apps/desktop/src를 pc_observation named context로 제공한다.
COPY --from=pc_observation generic-action-observation.mjs /test-contracts/generic-action-observation.mjs
ENV JOBIS_PC_OBSERVATION_MODULE=/test-contracts/generic-action-observation.mjs
COPY modeling ./modeling
COPY tests ./tests
# GPU 없이 검증하는 출력 계약·후처리·묶음 실행 진입점을 시험 이미지에 포함한다.
COPY notebooks/posting_extract/extract_v*.py notebooks/posting_extract/run_teacher.py notebooks/posting_extract/evidence_alignment.py notebooks/posting_extract/serve_batch.sh ./notebooks/posting_extract/
# 매일 공고 분석 GPU 작업자의 입력 생성·결과 전송 시험(ADR-0148). GPU·모델 없이 실행된다.
COPY notebooks/posting_extract/daily_analysis_worker.py notebooks/posting_extract/build_site_manifest.py notebooks/posting_extract/build_serving_manifest.py ./notebooks/posting_extract/
# 서비스 수용 회귀가 실제 저장소 정책을 대조한다. 보고서·원문은 포함하지 않는다.
COPY evaluation/collection/policy.json ./evaluation/collection/policy.json
RUN pytest -q

FROM deps AS runtime-deps
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
# 상세 공고의 기존 Playwright 경로도 실행할 수 있도록 Chromium과 시스템 의존성을 포함한다.
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && curl --version >/dev/null \
    && playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 jobis \
    && useradd --uid 10001 --gid jobis --create-home jobis \
    && mkdir -p /app/data \
    && chown jobis:jobis /app/data

FROM runtime-deps AS runtime
ENV COLLECTOR_DB_PATH=/app/data/jobs.db \
    FORWARDED_ALLOW_IPS=127.0.0.1 \
    AI_PORT=24482
COPY app ./app
COPY collector ./collector
COPY scripts ./scripts
RUN chmod -R a+rX /app/app /app/collector
USER 10001:10001
EXPOSE 24482
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
    CMD python -c "import json,os,urllib.request; r=json.load(urllib.request.urlopen('http://127.0.0.1:'+os.environ['AI_PORT']+'/health',timeout=4)); assert r['status']=='ok' and r['db'] is True"
CMD ["sh", "-c", "exec python -m uvicorn app.main:app --host 0.0.0.0 --port \"${AI_PORT}\" --proxy-headers --forwarded-allow-ips \"${FORWARDED_ALLOW_IPS}\""]
