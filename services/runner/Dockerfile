# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 AS dependencies
WORKDIR /app
COPY services/runner/package.json services/runner/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM dependencies AS test
COPY services/runner/src ./src
COPY services/runner/tests ./tests
COPY services/runner/tsconfig.json ./
COPY services/ai/app/ai/form_dom_reader.js ./src/form_dom_reader.js
RUN npm run check && npm test

FROM dependencies AS runtime
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright PORT=24483 RUNNER_STATE_DIR=/state
RUN npx playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10002 runner && useradd --uid 10002 --gid runner --create-home runner \
    && mkdir /state && chown runner:runner /state && chmod 700 /state
COPY --from=test /app/src ./src
COPY --from=test /app/tests ./tests
# Jenkins의 제한 umask가 checkout 파일에 적용돼도 비루트 프로세스가 소스를 읽는다.
RUN chmod -R a+rX /app
RUN RUNNER_BROWSER_TEST=1 npm test
USER 10002:10002
RUN npm test
EXPOSE 24483
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:24483/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.ts"]
