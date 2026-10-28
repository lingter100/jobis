# syntax=docker/dockerfile:1
FROM electronuserland/builder@sha256:f3a8d451994c881d0972e7b1846ee4d4fdc15eb41fc6b1f350b38cbf99ca90fe
WORKDIR /opt/jobis-package
COPY apps/desktop/package.json apps/desktop/package-lock.json ./
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN --mount=type=cache,target=/root/.npm npm ci
WORKDIR /work
