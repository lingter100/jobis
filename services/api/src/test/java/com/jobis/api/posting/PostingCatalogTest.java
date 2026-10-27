package com.jobis.api.posting;

import static org.assertj.core.api.Assertions.*;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class PostingCatalogTest {
  HttpServer server;
  String response;
  int status;
  String query;
  AtomicInteger calls;
  PostingCatalog catalog;
  MutableClock clock;
  ExecutorService serverWorkers;
  volatile boolean stallBody;
  CountDownLatch releaseBody;
  CountDownLatch bodyStarted;

  static class MutableClock extends Clock {
    Instant now = Instant.parse("2026-10-27T00:00:00Z");

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return now;
    }
  }

  @BeforeEach
  void setup() throws Exception {
    response =
        """
        {"items":[{"id":"test-1","title":"공고","companyName":"기업","endAt":"2026-10-30T23:59:00+09:00","isRolling":false}],"total":1}
        """;
    status = 200;
    calls = new AtomicInteger();
    clock = new MutableClock();
    stallBody = false;
    releaseBody = new CountDownLatch(1);
    bodyStarted = new CountDownLatch(1);
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    serverWorkers = Executors.newFixedThreadPool(2);
    server.setExecutor(serverWorkers);
    server.createContext(
        "/api/v1/job-postings",
        exchange -> {
          query = exchange.getRequestURI().getQuery();
          calls.incrementAndGet();
          byte[] body = response.getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().set("Content-Type", "application/json");
          exchange.sendResponseHeaders(status, body.length);
          try {
            if (stallBody) {
              exchange.getResponseBody().write(body, 0, 1);
              exchange.getResponseBody().flush();
              bodyStarted.countDown();
              try {
                releaseBody.await(5, TimeUnit.SECONDS);
              } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
              }
              exchange.getResponseBody().write(body, 1, body.length - 1);
            } else {
              exchange.getResponseBody().write(body);
            }
          } finally {
            exchange.close();
          }
        });
    server.start();
    catalog =
        new PostingCatalog(
            "http://127.0.0.1:" + server.getAddress().getPort(), clock, new ObjectMapper());
  }

  @AfterEach
  void stop() {
    releaseBody.countDown();
    server.stop(0);
    serverWorkers.shutdownNow();
  }

  @Test
  void readsFullHistoryCachesAndUsesOffsetDeadline() {
    var first = catalog.all();
    assertThat(first.get("test-1").deadlineAt()).isEqualTo(Instant.parse("2026-10-30T14:59:00Z"));
    assertThat(query).isEqualTo("since=0001-01-01");
    assertThat(catalog.all()).isSameAs(first);
    assertThat(calls.get()).isEqualTo(1);
  }

  @Test
  void rollingOrInvalidDatesAreUnknown() {
    response =
        """
        {"items":[{"id":"rolling","isRolling":true,"endAt":"2026-10-30T23:59:00+09:00"},
        {"id":"unknown","endAt":"2026-10-30"}],"total":2}
        """;
    assertThat(catalog.all().values()).allMatch(v -> v.deadlineAt() == null);
  }

  @Test
  void rejectsPartialAndDuplicateCatalogs() {
    response = "{\"items\":[],\"total\":3}";
    assertThatThrownBy(catalog::all).isInstanceOf(PostingCatalogUnavailableException.class);
    clock.now = clock.now.plusSeconds(5);
    response = "{\"items\":[{\"id\":\"a\"},{\"id\":\"a\"}],\"total\":2}";
    assertThatThrownBy(catalog::all).isInstanceOf(PostingCatalogUnavailableException.class);
    assertThat(calls.get()).isEqualTo(2);
  }

  @Test
  void outageIsNotAnEmptyCatalogAndUsesBriefFailureCooldown() {
    status = 503;
    assertThatThrownBy(catalog::all).isInstanceOf(PostingCatalogUnavailableException.class);
    status = 200;
    assertThatThrownBy(catalog::all).isInstanceOf(PostingCatalogUnavailableException.class);
    assertThat(calls.get()).isEqualTo(1);
    clock.now = clock.now.plusSeconds(5);
    assertThat(catalog.all()).hasSize(1);
    assertThat(calls.get()).isEqualTo(2);
  }

  @Test
  void indexesPositionAliasesWithoutChangingCanonicalIdentity() {
    response =
        """
        {"items":[{"id":"a-1","title":"묶인 공고","companyName":"기업",
        "endAt":"2026-10-30T23:59:00+09:00",
        "positions":[{"id":"a-1-1"},{"id":"b-2-1"},{"id":"b-2-1"}]}],"total":1}
        """;
    var postings = catalog.all();
    assertThat(postings).containsOnlyKeys("a-1", "b-2");
    assertThat(postings.get("b-2").id()).isEqualTo("a-1");
    assertThat(postings.get("b-2").aliases()).containsExactly("a-1", "b-2");
    assertThat(postings.get("b-2").title()).isEqualTo("묶인 공고");
    assertThat(postings.get("b-2").deadlineAt()).isEqualTo(Instant.parse("2026-10-30T14:59:00Z"));
  }

  @Test
  void ambiguousAliasesAndPaddedIdsCannotMisidentifyPostings() {
    response =
        """
        {"items":[{"id":"a","positions":[{"id":"same-1"}]},
        {"id":"b","positions":[{"id":"same-1"}]}],"total":2}
        """;
    assertThatThrownBy(catalog::all).isInstanceOf(PostingCatalogUnavailableException.class);
    clock.now = clock.now.plusSeconds(5);
    response = "{\"items\":[{\"id\":\"a \"}],\"total\":1}";
    assertThatThrownBy(catalog::all).isInstanceOf(PostingCatalogUnavailableException.class);
    assertThat(PostingCatalog.validId(" a")).isFalse();
    assertThat(PostingCatalog.validId("a ")).isFalse();
    assertThat(PostingCatalog.validId("A-1")).isTrue();
  }

  @Test
  void stalledResponseBodyReleasesCatalogLockAtDeadline() throws Exception {
    catalog =
        new PostingCatalog(
            "http://127.0.0.1:" + server.getAddress().getPort(),
            clock,
            new ObjectMapper(),
            Duration.ofMillis(200),
            Duration.ofSeconds(5));
    stallBody = true;
    long started = System.nanoTime();
    try (var callers = Executors.newFixedThreadPool(2)) {
      var first =
          callers.submit(
              () -> {
                assertThatThrownBy(catalog::all)
                    .isInstanceOf(PostingCatalogUnavailableException.class);
              });
      assertThat(bodyStarted.await(1, TimeUnit.SECONDS)).isTrue();
      first.get(2, TimeUnit.SECONDS);
      assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(2));
      var second =
          callers.submit(
              () -> {
                assertThatThrownBy(catalog::all)
                    .isInstanceOf(PostingCatalogUnavailableException.class);
              });
      second.get(1, TimeUnit.SECONDS);
      assertThat(calls.get()).isEqualTo(1);
      stallBody = false;
      clock.now = clock.now.plusSeconds(5);
      assertThat(callers.submit(catalog::all).get(2, TimeUnit.SECONDS)).hasSize(1);
      assertThat(calls.get()).isEqualTo(2);
    }
  }
}
