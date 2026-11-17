# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim@sha256:de170b39439eb0e5a3444ad7d60b015614a381e10fecae2e30ec9e735122f38d AS dependencies
WORKDIR /app
COPY apps/web/package.json apps/web/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM dependencies AS source
COPY apps/web/ ./
ENV NEXT_TELEMETRY_DISABLED=1

FROM source AS test
RUN npm run lint

# 정적 파일 생성은 lint와 분리한다. lint 통과 여부는 CI가 test 단계를 따로 빌드해 확인한다(EXP-0182).
FROM source AS build
ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_AI_API_URL
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL} \
    NEXT_PUBLIC_AI_API_URL=${NEXT_PUBLIC_AI_API_URL} \
    NEXT_PUBLIC_GOOGLE_CLIENT_ID=${NEXT_PUBLIC_GOOGLE_CLIENT_ID}
# Jenkins의 umask 0027로 checkout한 public 파일도 Nginx worker가 읽을 수 있어야 한다.
# 권한은 파일을 만든 계층에서 맞춘다. 런타임 계층에서 바꾸면 전체 파일을 다시 복사한다.
RUN test -n "$NEXT_PUBLIC_API_BASE_URL" && test -n "$NEXT_PUBLIC_AI_API_URL" \
    && npm run build \
    && chmod -R a+rX out

# 커밋·환경 표시는 정적 생성 뒤에 둔다. SHA만 바뀌면 Next.js 결과를 재사용한다(EXP-0189).
# 공개 API origin·OAuth ID는 위 계층의 입력이므로 환경별 정적 파일은 계속 따로 만든다.
ARG BUILD_SHA
ARG APP_ENV
RUN test -n "$BUILD_SHA" && test -n "$APP_ENV" \
    && mkdir -p out/.well-known \
    && printf '{"revision":"%s","environment":"%s"}\n' "$BUILD_SHA" "$APP_ENV" > out/.well-known/jobis-release.json \
    && chmod -R a+rX out/.well-known

FROM nginx:stable-alpine@sha256:970364228b1e4f932abc22d321932816782cca8a20b85a77552a7cfe9acfb3b5 AS runtime
COPY infra/deploy/nginx-web.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/out/ /usr/share/nginx/html/
EXPOSE 24480
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:24480/health/web || exit 1
