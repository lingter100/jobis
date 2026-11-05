package com.jobis.api.notice;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.admin.account.AdminAccountService;
import jakarta.servlet.http.Cookie;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** 공지 조회 노출 규칙과 관리자 작성·게시·내리기·삭제·감사 로그 (WF-ADM-10, SC-31). */
@SpringBootTest
@AutoConfigureMockMvc
class NoticeIntegrationTest {

  private static final String ADMIN_EMAIL = "admin@jobis.test";
  private static final String ADMIN_INITIAL = "initial-admin1!";
  private static final String ADMIN_PASSWORD = "changed-admin2@";

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired DataSource dataSource;
  @Autowired AdminAccountService accountService;
  @Autowired NoticeCleanupService cleanupService;

  private Cookie admin;

  @BeforeEach
  void setUp() throws Exception {
    new ResourceDatabasePopulator(new ClassPathResource("admin-test-schema.sql"))
        .execute(dataSource);
    cleanDatabase();
    admin = readyAdmin();
  }

  /** 다른 테스트가 회원을 지울 수 있도록 공지·감사 로그를 남기지 않는다. */
  @AfterEach
  void cleanDatabase() {
    for (String table :
        List.of(
            "notice",
            "admin_audit_log",
            "member_session",
            "member_oauth_identity",
            "member_credential",
            "app_member")) {
      jdbc.update("DELETE FROM " + table);
    }
  }

  @Test
  void usersSeeOnlyPublishedNoticesWithPinnedFirst() throws Exception {
    long older = publish(create("먼저 게시한 공지", false), null);
    long pinned = publish(create("고정 공지", true), null);
    long newer = publish(create("나중에 게시한 공지", false), null);
    long draft = create("작성 중 공지", false);
    long scheduled =
        publish(create("예약 공지", false), Instant.now().plus(Duration.ofDays(1)).toString());

    mockMvc
        .perform(get("/api/v1/notices"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[0].id").value(pinned))
        .andExpect(jsonPath("$.items[0].pinned").value(true))
        .andExpect(jsonPath("$.items[1].id").value(newer))
        .andExpect(jsonPath("$.items[2].id").value(older))
        .andExpect(jsonPath("$.items[0].body").doesNotExist())
        .andExpect(jsonPath("$.hasNext").value(false));

    mockMvc
        .perform(get("/api/v1/notices/" + newer))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.title").value("나중에 게시한 공지"))
        .andExpect(jsonPath("$.body").value("본문\n둘째 줄"));
    for (long hidden : new long[] {draft, scheduled, 999_999L}) {
      mockMvc
          .perform(get("/api/v1/notices/" + hidden))
          .andExpect(status().isNotFound())
          .andExpect(jsonPath("$.code").value("NOTICE_NOT_FOUND"));
    }
  }

  @Test
  void adminPublishesEditsAndUnpublishesWithAuditLog() throws Exception {
    long id = create("점검 안내", false);
    mockMvc
        .perform(get("/api/v1/admin/notices/" + id).cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("DRAFT"));

    mockMvc
        .perform(
            withJson(put("/api/v1/admin/notices/" + id), noticeJson("  점검 일정 변경  ", true)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.title").value("점검 일정 변경"))
        .andExpect(jsonPath("$.pinned").value(true));
    assertThat(auditCount()).isZero();

    mockMvc
        .perform(withCsrf(post("/api/v1/admin/notices/" + id + "/unpublish")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("NOTICE_NOT_PUBLISHED"));

    publish(id, null);
    mockMvc
        .perform(withCsrf(post("/api/v1/admin/notices/" + id + "/publish")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("NOTICE_ALREADY_PUBLISHED"));
    mockMvc
        .perform(withCsrf(post("/api/v1/admin/notices/" + id + "/unpublish")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("DRAFT"))
        .andExpect(jsonPath("$.publishedAt").doesNotExist());
    mockMvc.perform(get("/api/v1/notices/" + id)).andExpect(status().isNotFound());

    List<Map<String, Object>> rows =
        jdbc.queryForList(
            "SELECT action, target_type, target_id, detail_json FROM admin_audit_log "
                + "WHERE target_type = 'NOTICE' ORDER BY id");
    assertThat(rows).extracting(row -> row.get("action"))
        .containsExactly("NOTICE_PUBLISH", "NOTICE_UNPUBLISH");
    assertThat(rows)
        .allSatisfy(
            row -> {
              assertThat(row.get("target_type")).isEqualTo("NOTICE");
              assertThat(row.get("target_id")).isEqualTo(Long.toString(id));
              assertThat(row.get("detail_json").toString()).contains("점검 일정 변경");
            });

    mockMvc
        .perform(get("/api/v1/admin/notices").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].id").value(id))
        .andExpect(jsonPath("$.items[0].status").value("DRAFT"));
  }

  /** DB가 초 단위로 반올림해도 지금 게시한 공지가 예약 상태로 보이지 않는다 (S15P31B103-318). */
  @Test
  void publishNowStoresWholeSecondsAndIsVisibleImmediately() throws Exception {
    long id = create("지금 게시 공지", false);

    MvcResult result =
        mockMvc
            .perform(withCsrf(post("/api/v1/admin/notices/" + id + "/publish")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("PUBLISHED"))
            .andReturn();
    Instant publishedAt =
        Instant.parse(JsonPath.read(result.getResponse().getContentAsString(), "$.publishedAt"));
    assertThat(publishedAt.getNano()).isZero();

    mockMvc
        .perform(get("/api/v1/notices"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].id").value(id));
    mockMvc
        .perform(withJson(put("/api/v1/admin/notices/" + id), noticeJson("수정 시도", false)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("NOTICE_PUBLISHED_LOCKED"));
  }

  @Test
  void scheduledNoticeCanBeRescheduledOrUnpublished() throws Exception {
    long id = create("예약 공지", false);
    String later = Instant.now().plus(Duration.ofDays(2)).toString();
    publish(id, Instant.now().plus(Duration.ofDays(1)).toString());
    mockMvc
        .perform(
            withJson(post("/api/v1/admin/notices/" + id + "/publish"), "{\"publishAt\":\"" + later + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("SCHEDULED"));
    mockMvc
        .perform(withCsrf(post("/api/v1/admin/notices/" + id + "/unpublish")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("DRAFT"));
  }

  @Test
  void publishedNoticeCannotBeEditedOrDeletedUntilUnpublished() throws Exception {
    long id = publish(create("게시 중 공지", false), null);

    mockMvc
        .perform(withJson(put("/api/v1/admin/notices/" + id), noticeJson("바꾼 제목", false)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("NOTICE_PUBLISHED_LOCKED"))
        .andExpect(jsonPath("$.message").value("게시 중인 게시글입니다."));
    mockMvc
        .perform(withCsrf(delete("/api/v1/admin/notices/" + id)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("NOTICE_PUBLISHED_LOCKED"));
    mockMvc
        .perform(get("/api/v1/notices/" + id))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.title").value("게시 중 공지"));

    mockMvc
        .perform(withCsrf(post("/api/v1/admin/notices/" + id + "/unpublish")))
        .andExpect(status().isOk());
    mockMvc
        .perform(withJson(put("/api/v1/admin/notices/" + id), noticeJson("바꾼 제목", false)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.title").value("바꾼 제목"));
    mockMvc
        .perform(withCsrf(delete("/api/v1/admin/notices/" + id)))
        .andExpect(status().isNoContent());
  }

  @Test
  void scheduledNoticeCanBeEditedAndDeleted() throws Exception {
    long id =
        publish(create("예약 공지", false), Instant.now().plus(Duration.ofDays(1)).toString());

    mockMvc
        .perform(withJson(put("/api/v1/admin/notices/" + id), noticeJson("예약 공지 수정", false)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("SCHEDULED"))
        .andExpect(jsonPath("$.title").value("예약 공지 수정"));
    mockMvc
        .perform(withCsrf(delete("/api/v1/admin/notices/" + id)))
        .andExpect(status().isNoContent());
  }

  @Test
  void deletedNoticeIsHiddenEverywhereWithoutAuditLog() throws Exception {
    long kept = create("남는 공지", false);
    long deleted = create("지운 공지", false);

    mockMvc
        .perform(withCsrf(delete("/api/v1/admin/notices/" + deleted)))
        .andExpect(status().isNoContent());

    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM notice", Long.class)).isEqualTo(2);
    assertThat(auditCount()).isZero();
    mockMvc
        .perform(get("/api/v1/admin/notices").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(kept));
    mockMvc
        .perform(get("/api/v1/admin/notices/" + deleted).cookie(admin))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("NOTICE_NOT_FOUND"));
    mockMvc
        .perform(withJson(put("/api/v1/admin/notices/" + deleted), noticeJson("다시", false)))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(withCsrf(post("/api/v1/admin/notices/" + deleted + "/publish")))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(withCsrf(delete("/api/v1/admin/notices/" + deleted)))
        .andExpect(status().isNotFound());
  }

  @Test
  void cleanupRemovesOnlyNoticesPastTenDayRetention() throws Exception {
    long recent = create("최근 삭제", false);
    long old = create("오래전 삭제", false);
    long active = create("삭제 안 함", false);
    Instant now = Instant.parse("2026-11-20T00:00:00Z");
    // JDBC 직접 입력은 JVM 시간대 영향을 받을 수 있어 10일 경계에서 하루씩 떨어뜨린다.
    jdbc.update(
        "UPDATE notice SET deleted_at = ? WHERE id = ?",
        java.sql.Timestamp.from(now.minus(Duration.ofDays(9))),
        recent);
    jdbc.update(
        "UPDATE notice SET deleted_at = ? WHERE id = ?",
        java.sql.Timestamp.from(now.minus(Duration.ofDays(11))),
        old);

    assertThat(cleanupService.run(now)).isEqualTo(1);
    assertThat(jdbc.queryForList("SELECT id FROM notice ORDER BY id", Long.class))
        .containsExactly(recent, active);
  }

  @Test
  void noticeInputIsValidatedAndAdminApiIsProtected() throws Exception {
    mockMvc
        .perform(withJson(post("/api/v1/admin/notices"), noticeJson(" ", false)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.details.title").exists());
    mockMvc
        .perform(
            withJson(
                post("/api/v1/admin/notices"),
                "{\"title\":\"제목\",\"body\":\"%s\",\"pinned\":false}"
                    .formatted("가".repeat(20_001))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.body").exists());

    mockMvc.perform(get("/api/v1/admin/notices")).andExpect(status().isUnauthorized());
    Cookie user = signupUser();
    mockMvc
        .perform(get("/api/v1/admin/notices").cookie(user))
        .andExpect(status().isForbidden());
  }

  private long create(String title, boolean pinned) throws Exception {
    MvcResult result =
        mockMvc
            .perform(withJson(post("/api/v1/admin/notices"), noticeJson(title, pinned)))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.status").value("DRAFT"))
            .andReturn();
    return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private long publish(long id, String publishAt) throws Exception {
    MockHttpServletRequestBuilder request = post("/api/v1/admin/notices/" + id + "/publish");
    if (publishAt == null) {
      mockMvc.perform(withCsrf(request)).andExpect(status().isOk());
    } else {
      mockMvc
          .perform(withJson(request, "{\"publishAt\":\"" + publishAt + "\"}"))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.status").value("SCHEDULED"));
    }
    // 같은 시각에 게시한 공지의 순서가 id로만 갈리지 않도록 게시 시각을 벌린다.
    Thread.sleep(5);
    return id;
  }

  private String noticeJson(String title, boolean pinned) {
    return "{\"title\":\"%s\",\"body\":\"본문\\n둘째 줄\",\"pinned\":%s}".formatted(title, pinned);
  }

  private MockHttpServletRequestBuilder withJson(MockHttpServletRequestBuilder request, String json)
      throws Exception {
    return withCsrf(request).contentType(MediaType.APPLICATION_JSON).content(json);
  }

  private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request)
      throws Exception {
    MvcResult csrf =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token");
    return request
        .cookie(admin, csrf.getResponse().getCookie("XSRF-TOKEN"))
        .header("X-XSRF-TOKEN", token);
  }

  private long auditCount() {
    // 첫 관리자 생성(ADMIN_BOOTSTRAP) 기록은 빼고 공지 행위만 센다.
    return jdbc.queryForObject(
        "SELECT COUNT(*) FROM admin_audit_log WHERE target_type = 'NOTICE'", Long.class);
  }

  private Cookie readyAdmin() throws Exception {
    assertThat(accountService.bootstrap(ADMIN_EMAIL, ADMIN_INITIAL)).isTrue();
    Cookie session = login(ADMIN_EMAIL, ADMIN_INITIAL);
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    mockMvc
        .perform(
            post("/api/v1/admin/auth/password")
                .cookie(session, csrf.getResponse().getCookie("XSRF-TOKEN"))
                .header(
                    "X-XSRF-TOKEN",
                    JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"currentPassword\":\"%s\",\"newPassword\":\"%s\"}"
                        .formatted(ADMIN_INITIAL, ADMIN_PASSWORD)))
        .andExpect(status().isNoContent());
    return session;
  }

  private Cookie login(String email, String password) throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    return mockMvc
        .perform(
            post("/api/v1/admin/auth/login")
                .cookie(csrf.getResponse().getCookie("XSRF-TOKEN"))
                .header(
                    "X-XSRF-TOKEN",
                    JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password)))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getCookie("JOBIS_SESSION");
  }

  private Cookie signupUser() throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    return mockMvc
        .perform(
            post("/api/v1/auth/signup")
                .cookie(csrf.getResponse().getCookie("XSRF-TOKEN"))
                .header(
                    "X-XSRF-TOKEN",
                    JsonPath.<String>read(csrf.getResponse().getContentAsString(), "$.token"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email":"user@example.com","password":"safe-password1!","nickname":"일반회원",
                     "termsAgreed":true,"privacyAgreed":true}
                    """))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getCookie("JOBIS_SESSION");
  }
}
