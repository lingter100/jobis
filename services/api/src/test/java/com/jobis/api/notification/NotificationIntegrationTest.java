package com.jobis.api.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.posting.PostingCatalog;
import com.jobis.api.posting.PostingCatalogUnavailableException;
import com.jobis.api.posting.PostingSummary;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:notification;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "jobis.notifications.enabled=false"
    })
@AutoConfigureMockMvc
class NotificationIntegrationTest {
  private static final String API = "/api/v1/notifications";
  private static final Instant NOW = Instant.parse("2026-10-27T03:00:00Z");
  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired NotificationService service;
  @Autowired MutableClock clock;
  @MockitoBean PostingCatalog catalog;

  static class MutableClock extends Clock {
    Instant now = NOW;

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

  @TestConfiguration
  static class Config {
    @Bean
    @Primary
    MutableClock notificationClock() {
      return new MutableClock();
    }
  }

  @BeforeEach
  void setup() {
    clock.now = NOW;
    new ResourceDatabasePopulator(new ClassPathResource("notification-test-schema.sql"))
        .execute(jdbc.getDataSource());
    jdbc.update("DELETE FROM notification");
    jdbc.update("DELETE FROM job_posting_bookmark");
    jdbc.update("DELETE FROM app_member");
    for (long id : new long[] {1, 2}) {
      jdbc.update(
          """
          INSERT INTO app_member(id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at)
          VALUES(?,?,?,'USER','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
          """,
          id,
          id + "@example.com",
          "회원" + id);
    }
    when(catalog.all()).thenReturn(Map.of());
  }

  RequestPostProcessor owner(long id) {
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(id, id + "@example.com", "회원" + id, "USER"), null, List.of()));
  }

  PostingSummary posting(String id, Instant deadline) {
    return new PostingSummary(id, "검증기업", "백엔드 개발자", deadline, false);
  }

  void bookmark(long member, String postingId, Instant createdAt) {
    jdbc.update(
        """
        INSERT INTO job_posting_bookmark(member_id,posting_id,title,company_name,deadline_at,created_at)
        VALUES(?,?,?, ?, NULL, ?)
        """,
        member,
        postingId,
        "이전 공고 제목",
        "검증기업",
        Timestamp.from(createdAt));
  }

  long count() {
    return jdbc.queryForObject("SELECT COUNT(*) FROM notification", Long.class);
  }

  @Test
  void generatesActualDeadlineEventAndPersistsReadStateAcrossServiceInstances() throws Exception {
    bookmark(1, "test-1", NOW.minusSeconds(3600));
    when(catalog.all()).thenReturn(Map.of("test-1", posting("test-1", NOW.plusSeconds(7200))));
    mvc.perform(get(API).with(owner(1)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].type").value("FAVORITE_DEADLINE"))
        .andExpect(jsonPath("$.items[0].postingId").value("test-1"))
        .andExpect(jsonPath("$.items[0].targetStatus").value("AVAILABLE"))
        .andExpect(jsonPath("$.unreadCount").value(1));
    var item = service.list(1, 50, 0).items().getFirst();
    mvc.perform(patch(API + "/" + item.id() + "/read").with(owner(1)).with(csrf()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.readAt").value(NOW.toString()));
    clock.now = NOW.plusSeconds(60);
    service.markRead(1, item.id());
    var freshService = new NotificationService(jdbc, clock, catalog, 24);
    var restored = freshService.list(1, 50, 0);
    assertThat(restored.unreadCount()).isZero();
    assertThat(restored.items().getFirst().readAt()).isEqualTo(NOW);
    assertThat(restored.total()).isEqualTo(1);
  }

  @Test
  void rejectsOtherAccountsMissingAuthenticationAndMissingCsrf() throws Exception {
    bookmark(1, "test-1", NOW.minusSeconds(3600));
    when(catalog.all()).thenReturn(Map.of("test-1", posting("test-1", NOW.plusSeconds(60))));
    service.generatePending();
    String id = service.list(1, 50, 0).items().getFirst().id();
    mvc.perform(get(API)).andExpect(status().isUnauthorized());
    mvc.perform(get(API).with(owner(2)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(patch(API + "/" + id + "/read").with(owner(1))).andExpect(status().isForbidden());
    mvc.perform(patch(API + "/" + id + "/read").with(owner(2)).with(csrf()))
        .andExpect(status().isNotFound());
    assertThat(service.list(1, 50, 0).unreadCount()).isEqualTo(1);
  }

  @Test
  void repeatedAndConcurrentScansCreateOneEventForEachOwner() throws Exception {
    bookmark(1, "test-1", NOW.minusSeconds(3600));
    bookmark(2, "test-1", NOW.minusSeconds(3600));
    when(catalog.all()).thenReturn(Map.of("test-1", posting("test-1", NOW.plusSeconds(60))));
    try (var executor = Executors.newFixedThreadPool(6)) {
      List<Callable<Void>> scans =
          java.util.stream.IntStream.range(0, 12)
              .mapToObj(
                  i ->
                      (Callable<Void>)
                          () -> {
                            service.generatePending();
                            return null;
                          })
              .toList();
      for (var future : executor.invokeAll(scans)) future.get();
    }
    service.generatePending();
    assertThat(count()).isEqualTo(2);
    assertThat(service.list(1, 50, 0).total()).isEqualTo(1);
    assertThat(service.list(2, 50, 0).total()).isEqualTo(1);
  }

  @Test
  void knownWindowBoundaryRollingAndUnknownDatesAreDistinguished() {
    for (String id : List.of("boundary", "later", "rolling", "unknown", "deleted")) {
      bookmark(1, id, NOW.minusSeconds(3600));
    }
    when(catalog.all())
        .thenReturn(
            Map.of(
                "boundary", posting("boundary", NOW.plusSeconds(72 * 3600)),
                "later", posting("later", NOW.plusSeconds(72 * 3600 + 1)),
                "rolling", new PostingSummary("rolling", "회사", "상시", NOW.plusSeconds(60), true),
                "unknown", posting("unknown", null)));
    service.generatePending();
    assertThat(service.list(1, 50, 0).items())
        .extracting(NotificationView::postingId)
        .containsExactly("boundary");
  }

  @Test
  void missedDeadlineIsRecoveredWithoutNotifyingAlreadyClosedNewBookmarks() {
    bookmark(1, "missed", NOW.minusSeconds(3 * 3600));
    bookmark(1, "already-closed", NOW);
    when(catalog.all())
        .thenReturn(
            Map.of(
                "missed", posting("missed", NOW.minusSeconds(3600)),
                "already-closed", posting("already-closed", NOW.minusSeconds(3600))));
    service.generatePending();
    var result = service.list(1, 50, 0);
    assertThat(result.items()).hasSize(1);
    assertThat(result.items().getFirst().targetStatus()).isEqualTo("CLOSED");
    assertThat(result.items().getFirst().message()).contains("마감되었습니다");
  }

  @Test
  void changedDeadlineCreatesOneNewEventAndReaddingFavoriteDoesNotDuplicate() {
    bookmark(1, "test-1", NOW.minusSeconds(3600));
    when(catalog.all()).thenReturn(Map.of("test-1", posting("test-1", NOW.plusSeconds(3600))));
    service.generatePending();
    when(catalog.all()).thenReturn(Map.of("test-1", posting("test-1", NOW.plusSeconds(7200))));
    service.generatePending();
    jdbc.update("DELETE FROM job_posting_bookmark");
    bookmark(1, "test-1", NOW);
    service.generatePending();
    assertThat(count()).isEqualTo(2);
  }

  @Test
  void currentDeletedAndClosedTargetsDoNotEraseEventHistory() {
    bookmark(1, "test-1", NOW.minusSeconds(3600));
    when(catalog.all()).thenReturn(Map.of("test-1", posting("test-1", NOW.plusSeconds(60))));
    service.generatePending();
    clock.now = NOW.plusSeconds(60);
    assertThat(service.list(1, 50, 0).items().getFirst().targetStatus()).isEqualTo("CLOSED");
    when(catalog.all()).thenReturn(Map.of());
    assertThat(service.list(1, 50, 0).items().getFirst().targetStatus()).isEqualTo("DELETED");
    jdbc.update("DELETE FROM job_posting_bookmark");
    assertThat(service.list(1, 50, 0).total()).isEqualTo(1);
  }

  @Test
  void upstreamFailureKeepsStoredNotificationsAndReadingAvailable() throws Exception {
    bookmark(1, "test-1", NOW.minusSeconds(3600));
    when(catalog.all()).thenReturn(Map.of("test-1", posting("test-1", NOW.plusSeconds(60))));
    service.generatePending();
    String id = service.list(1, 50, 0).items().getFirst().id();
    when(catalog.all()).thenThrow(new PostingCatalogUnavailableException());
    mvc.perform(get(API).with(owner(1)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].targetStatus").value("UNAVAILABLE"));
    mvc.perform(patch(API + "/" + id + "/read").with(owner(1)).with(csrf()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.targetStatus").value("UNAVAILABLE"));
    assertThat(count()).isEqualTo(1);
  }

  @Test
  void failedPersistenceIsNotReportedAsSuccessfulGeneration() throws Exception {
    bookmark(1, "test-1", NOW.minusSeconds(3600));
    when(catalog.all()).thenReturn(Map.of("test-1", posting("test-1", NOW.plusSeconds(60))));
    jdbc.execute("ALTER TABLE notification ADD CONSTRAINT test_reject_notification CHECK (1=0)");
    try {
      mvc.perform(get(API).with(owner(1)))
          .andExpect(status().isServiceUnavailable())
          .andExpect(jsonPath("$.code").value("NOTIFICATION_STORE_UNAVAILABLE"));
      assertThat(count()).isZero();
    } finally {
      jdbc.execute("ALTER TABLE notification DROP CONSTRAINT test_reject_notification");
    }
    service.generatePending();
    assertThat(count()).isEqualTo(1);
  }

  @Test
  void inactiveMembersDoNotReceiveNewEvents() {
    bookmark(1, "test-1", NOW.minusSeconds(3600));
    jdbc.update(
        "UPDATE app_member SET status='WITHDRAWN', deleted_at=? WHERE id=1", Timestamp.from(NOW));
    when(catalog.all()).thenReturn(Map.of("test-1", posting("test-1", NOW.plusSeconds(60))));
    service.generatePending();
    assertThat(count()).isZero();
  }

  @Test
  void previousPostingAliasGeneratesNotificationWithOriginalEventIdentity() {
    bookmark(1, "old-posting", NOW.minusSeconds(3600));
    var current =
        new PostingSummary(
            "canonical",
            "기업",
            "묶인 공고",
            NOW.plusSeconds(7200),
            false,
            List.of("canonical", "old-posting"));
    when(catalog.all()).thenReturn(Map.of("canonical", current, "old-posting", current));
    service.generatePending();
    var event = service.list(1, 50, 0).items().getFirst();
    assertThat(event.postingId()).isEqualTo("old-posting");
    assertThat(event.targetStatus()).isEqualTo("AVAILABLE");
    assertThat(event.message()).contains("묶인 공고");
    service.generatePending();
    assertThat(count()).isEqualTo(1);
  }

  @Test
  void paginationReportsTotalAndUnreadAcrossAllPages() throws Exception {
    for (int i = 0; i < 3; i++) {
      jdbc.update(
          """
          INSERT INTO notification(id,member_id,notification_type,posting_id,deadline_at,title,message,created_at,read_at)
          VALUES(?,1,'FAVORITE_DEADLINE',?,?,'알림','마감',?,NULL)
          """,
          UUID.randomUUID().toString(),
          "test-" + i,
          Timestamp.from(NOW),
          Timestamp.from(NOW.plusSeconds(i)));
    }
    mvc.perform(get(API + "?limit=1&offset=1").with(owner(1)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].postingId").value("test-1"))
        .andExpect(jsonPath("$.unreadCount").value(3))
        .andExpect(jsonPath("$.total").value(3));
    for (String query : List.of("?limit=0", "?limit=101", "?offset=-1")) {
      mvc.perform(get(API + query).with(owner(1))).andExpect(status().isBadRequest());
    }
  }
}
