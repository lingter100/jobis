# syntax=docker/dockerfile:1
FROM maven:3.9-eclipse-temurin-21@sha256:99e61abcff91a9b1333463bd8451fb18495d6eba9250ac66a338b518f8278320 AS build
WORKDIR /workspace
COPY pom.xml ./
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp dependency:go-offline
COPY src ./src

FROM build AS test
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp clean verify

# 실행 jar는 시험과 분리해 만든다. 시험 통과 여부는 CI가 test 단계를 따로 빌드해 확인한다(EXP-0182).
FROM build AS package
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp -Dmaven.test.skip=true clean package

FROM eclipse-temurin:21-jre-jammy@sha256:affcab5356e1270ac35d2361ee83135af2f03e8d580eca78a6d5d6fdbf048db0 AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 jobis \
    && useradd --uid 10001 --gid jobis --no-create-home jobis
WORKDIR /app
COPY --from=package --chown=jobis:jobis /workspace/target/api-0.1.0-SNAPSHOT.jar ./api.jar
ENV SERVER_PORT=24481 \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70.0 -XX:+ExitOnOutOfMemoryError"
USER 10001:10001
EXPOSE 24481
HEALTHCHECK --interval=15s --timeout=5s --start-period=90s --retries=4 \
    CMD curl --fail --silent "http://127.0.0.1:${SERVER_PORT}/actuator/health" >/dev/null || exit 1
ENTRYPOINT ["java", "-jar", "/app/api.jar"]
