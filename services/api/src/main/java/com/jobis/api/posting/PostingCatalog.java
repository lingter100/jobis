package com.jobis.api.posting;

import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.GZIPInputStream;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 완전한 공개 목록만 캐시한다. 장애나 잘린 응답을 공고 삭제로 해석하지 않는다. */
@Component
public class PostingCatalog {
  private static final int MAX_BYTES = 64 * 1024 * 1024;
  private static final ScheduledThreadPoolExecutor BODY_DEADLINES = bodyDeadlines();
  private final URI uri;
  private final Clock clock;
  private final ObjectMapper mapper;
  private final HttpClient client;
  private final Duration requestTimeout;
  private final Duration failureCooldown;
  private Map<String, PostingSummary> cached;
  private Instant expiresAt = Instant.MIN;
  private Instant retryAfter = Instant.MIN;

  @Autowired
  public PostingCatalog(
      @Value("${POSTING_CATALOG_URL:http://ai:24482}") String baseUrl,
      Clock clock,
      ObjectMapper mapper) {
    this(baseUrl, clock, mapper, Duration.ofSeconds(10), Duration.ofSeconds(5));
  }

  PostingCatalog(
      String baseUrl,
      Clock clock,
      ObjectMapper mapper,
      Duration requestTimeout,
      Duration failureCooldown) {
    this.uri = URI.create(baseUrl.replaceAll("/+$", "") + "/api/v1/job-postings?since=0001-01-01");
    this.clock = clock;
    this.mapper = mapper;
    this.requestTimeout = requestTimeout;
    this.failureCooldown = failureCooldown;
    this.client =
        HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
  }

  public synchronized Map<String, PostingSummary> all() {
    if (cached != null && clock.instant().isBefore(expiresAt)) return cached;
    if (clock.instant().isBefore(retryAfter)) throw new PostingCatalogUnavailableException();
    try {
      long started = System.nanoTime();
      var request =
          HttpRequest.newBuilder(uri)
              .timeout(requestTimeout)
              .header("Accept", "application/json")
              .header("Accept-Encoding", "gzip")
              .GET()
              .build();
      var response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
      try (InputStream raw = response.body()) {
        if (response.statusCode() != 200) throw new PostingCatalogUnavailableException();
        long remaining = requestTimeout.toNanos() - (System.nanoTime() - started);
        if (remaining <= 0) throw new PostingCatalogUnavailableException();
        var timedOut = new AtomicBoolean(false);
        // ofInputStream의 요청 timeout은 본문 read를 제한하지 않는다. 같은 전체 기한에 스트림을 닫는다.
        var deadline =
            BODY_DEADLINES.schedule(
                () -> {
                  timedOut.set(true);
                  try {
                    raw.close();
                  } catch (java.io.IOException ignored) {
                    // read 실패는 호출 스레드에서 같은 공고 서버 장애로 처리한다.
                  }
                },
                remaining,
                TimeUnit.NANOSECONDS);
        try {
          String encoding = response.headers().firstValue("Content-Encoding").orElse("");
          if (!encoding.isBlank() && !encoding.equalsIgnoreCase("gzip"))
            throw new PostingCatalogUnavailableException();
          try (InputStream input =
              encoding.equalsIgnoreCase("gzip") ? new GZIPInputStream(raw) : raw) {
            byte[] body = input.readNBytes(MAX_BYTES + 1);
            if (timedOut.get() || body.length > MAX_BYTES)
              throw new PostingCatalogUnavailableException();
            var result = parse(mapper.readTree(body));
            cached = Map.copyOf(result);
            expiresAt = clock.instant().plusSeconds(60);
            retryAfter = Instant.MIN;
            return cached;
          }
        } finally {
          deadline.cancel(false);
        }
      }
    } catch (InterruptedException error) {
      Thread.currentThread().interrupt();
      retryAfter = clock.instant().plus(failureCooldown);
      throw new PostingCatalogUnavailableException();
    } catch (Exception error) {
      // 외부 주소·응답 원문을 사용자 오류나 로그에 포함하지 않는다.
      retryAfter = clock.instant().plus(failureCooldown);
      throw new PostingCatalogUnavailableException();
    }
  }

  private static ScheduledThreadPoolExecutor bodyDeadlines() {
    var executor =
        new ScheduledThreadPoolExecutor(
            1,
            task -> {
              var thread = new Thread(task, "posting-catalog-body-deadline");
              thread.setDaemon(true);
              return thread;
            });
    executor.setRemoveOnCancelPolicy(true);
    return executor;
  }

  private Map<String, PostingSummary> parse(JsonNode body) {
    var items = body.path("items");
    if (!items.isArray()
        || !body.path("total").isIntegralNumber()
        || body.path("total").asInt(-1) != items.size())
      throw new PostingCatalogUnavailableException();
    var canonical = new HashMap<String, PostingSummary>();
    for (var item : items) {
      String id = item.path("id").asString("");
      if (!validId(id) || canonical.containsKey(id)) throw new PostingCatalogUnavailableException();
      var aliases = new LinkedHashSet<String>();
      aliases.add(id);
      var positions = item.path("positions");
      if (!positions.isMissingNode() && !positions.isArray())
        throw new PostingCatalogUnavailableException();
      if (positions.isArray()) {
        for (var position : positions) {
          String positionId = position.path("id").asString("");
          String alias =
              positionId.endsWith("-1")
                  ? positionId.substring(0, positionId.length() - 2)
                  : positionId;
          if (!validId(alias)) throw new PostingCatalogUnavailableException();
          aliases.add(alias);
        }
      }
      boolean rolling = item.path("isRolling").asBoolean(false);
      Instant deadline = null;
      if (!rolling) {
        try {
          deadline = OffsetDateTime.parse(item.path("endAt").asString("")).toInstant();
        } catch (java.time.format.DateTimeParseException ignored) {
          // 미상·불명확한 마감 시각은 임의로 만들지 않는다.
        }
      }
      canonical.put(
          id,
          new PostingSummary(
              id,
              display(item, "companyName", "회사명 미표기", 255),
              display(item, "title", "공고명 미표기", 500),
              deadline,
              rolling,
              List.copyOf(aliases)));
    }
    var result = new HashMap<String, PostingSummary>();
    for (var posting : canonical.values()) {
      for (String alias : posting.aliases()) {
        var previous = result.putIfAbsent(alias, posting);
        if (previous != null && !previous.id().equals(posting.id()))
          throw new PostingCatalogUnavailableException();
      }
    }
    return result;
  }

  public static boolean validId(String id) {
    return id != null
        && !id.isBlank()
        && id.equals(id.strip())
        && id.length() <= 191
        && id.codePoints().noneMatch(c -> Character.isISOControl(c) || c == '/' || c == '\\');
  }

  private static String display(JsonNode row, String field, String fallback, int max) {
    String value = row.path(field).asString(fallback).strip();
    if (value.isEmpty()) return fallback;
    return value.codePointCount(0, value.length()) > max
        ? value.substring(0, value.offsetByCodePoints(0, max))
        : value;
  }
}
