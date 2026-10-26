# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim@sha256:de170b39439eb0e5a3444ad7d60b015614a381e10fecae2e30ec9e735122f38d AS dependencies
WORKDIR /app
COPY apps/web/package.json apps/web/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM dependencies AS test
COPY apps/web/ ./
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run lint

FROM test AS build
ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_AI_API_URL
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID
ARG BUILD_SHA
ARG APP_ENV
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL} \
    NEXT_PUBLIC_AI_API_URL=${NEXT_PUBLIC_AI_API_URL} \
    NEXT_PUBLIC_GOOGLE_CLIENT_ID=${NEXT_PUBLIC_GOOGLE_CLIENT_ID}
RUN test -n "$NEXT_PUBLIC_API_BASE_URL" && test -n "$NEXT_PUBLIC_AI_API_URL" \
    && test -n "$BUILD_SHA" && test -n "$APP_ENV" \
    && npm run build \
    && mkdir -p out/.well-known \
    && printf '{"revision":"%s","environment":"%s"}\n' "$BUILD_SHA" "$APP_ENV" > out/.well-known/jobis-release.json

FROM nginx:stable-alpine@sha256:970364228b1e4f932abc22d321932816782cca8a20b85a77552a7cfe9acfb3b5 AS runtime
COPY infra/deploy/nginx-web.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/out/ /usr/share/nginx/html/
# Jenkins의 umask 0027로 checkout한 public 파일도 Nginx worker가 읽을 수 있어야 한다.
RUN chmod -R a+rX /usr/share/nginx/html
EXPOSE 24480
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:24480/health/web || exit 1
