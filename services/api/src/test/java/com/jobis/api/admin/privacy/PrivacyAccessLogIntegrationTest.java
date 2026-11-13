package com.jobis.api.admin.privacy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.admin.account.AdminAccountService;
import com.jobis.api.admin.account.IssueAdminAccountRequest;
import com.jobis.api.admin.account.IssuedAdminAccount;
import com.jobis.api.common.privacy.PersonalDataCipher;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** 개인정보 조회 기록(접속기록)과 점검 API (「개인정보의 안전성 확보조치 기준」 제8조, ADR-0088). */
@SpringBootTest
@AutoConfigureMockMvc
class PrivacyAccessLogIntegrationTest {

  private static final String ADMIN_EMAIL = "admin@jobis.test";
  private static final String ADMIN_INITIAL = "initial-admin1!";
  private static final String ADMIN_PASSWORD = "changed-admin2@";
  private static final String USER_PASSWORD = "safe-password1!";
  private static final String ADMIN_IP = "203.0.113.7";

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired PersonalDataCipher cipher;
  @Autowired DataSource dataSource;
  @Autowired AdminAccountService accountService;
  @Autowired PrivacyAccessLogService logService;

  private Cookie admin;
  private long adminId;

  @BeforeEach
  void setUp() throws Exception {
    new ResourceDatabasePopulator(new ClassPathResource("admin-test-schema.sql"))
        .execute(dataSource);
    cleanDatabase();
    admin = readyAdmin(ADMIN_EMAIL, ADMIN_INITIAL);
    adminId = memberId(ADMIN_EMAIL);
  }

  @AfterEach
  void cleanDatabase() {
    for (String table :
        List.of(
            "admin_privacy_access_log",
            "inquiry",
            "admin_profile",
            "admin_audit_log",
            "member_session",
            "member_oauth_identity",
            "member_credential",
            "app_member")) {
      jdbc.update("DELETE FROM " + table);
    }
  }

  @Test
  void eachPrivacyAccessIsRecordedWithAdminTargetAndIp() throws Exception {
    signup("user1@example.com", "기록회원");
    long userId = memberId("user1@example.com");
    Timestamp now = Timestamp.from(Instant.now());
    jdbc.update(
        "INSERT INTO inquiry (inquiry_no, member_id, client_request_id, inquiry_type, content_enc, "
            + "status, privacy_agreed_at, created_at, updated_at) VALUES "
            + "('INQ-20261105-0001', ?, ?, 'SERVICE', ?, 'RECEIVED', ?, ?, ?)",
        userId, UUID.randomUUID().toString(), cipher.encrypt("문의 본문"), now, now, now);
    long inquiryId = jdbc.queryForObject("SELECT id FROM inquiry", Long.class);

    mockMvc
        .perform(get("/api/v1/admin/members").param("query", "user1").cookie(admin).with(ip()))
        .andExpect(status().isOk());
    mockMvc
        .perform(get("/api/v1/admin/members/" + userId).cookie(admin).with(ip()))
        .andExpect(status().isOk());
    mockMvc
        .perform(get("/api/v1/admin/members/" + userId + "/detail").cookie(admin).with(ip()))
        .andExpect(status().isOk());
    mockMvc
        .perform(get("/api/v1/admin/members/" + userId + "/email").cookie(admin).with(ip()))
        .andExpect(status().isOk());
    mockMvc
        .perform(get("/api/v1/admin/inquiries/" + inquiryId).cookie(admin).with(ip()))
        .andExpect(status().isOk());
    mockMvc
        .perform(get("/api/v1/admin/members/999999/email").cookie(admin).with(ip()))
        .andExpect(status().isNotFound());

    List<Map<String, Object>> rows =
        jdbc.queryForList(
            "SELECT admin_member_id, action, target_type, target_id, detail_json, client_ip "
                + "FROM admin_privacy_access_log ORDER BY id");
    assertThat(rows)
        .extracting(row -> row.get("action"))
        .containsExactly(
            "MEMBER_LIST", "MEMBER_DETAIL", "MEMBER_DETAIL", "MEMBER_EMAIL_VIEW", "INQUIRY_DETAIL");
    assertThat(rows)
        .allSatisfy(
            row -> {
              assertThat(((Number) row.get("admin_member_id")).longValue()).isEqualTo(adminId);
              assertThat(row.get("client_ip")).isEqualTo(ADMIN_IP);
            });
    assertThat(rows.get(0).get("target_id")).isNull();
    assertThat(rows.get(0).get("detail_json").toString())
        .contains("\"query\":\"user1\"", "\"memberIds\":[" + userId + "]");
    assertThat(rows.get(3).get("target_type")).isEqualTo("MEMBER");
    assertThat(((Number) rows.get(3).get("target_id")).longValue()).isEqualTo(userId);
    assertThat(rows.get(3).get("detail_json")).isNull();
    assertThat(rows.get(4).get("target_type")).isEqualTo("INQUIRY");
    assertThat(((Number) rows.get(4).get("target_id")).longValue()).isEqualTo(inquiryId);
    assertThat(rows.get(4).get("detail_json").toString()).contains("\"memberId\":" + userId);
    assertThat(rows.toString()).doesNotContain("user1@example.com", "문의 본문");
  }

  @Test
  void superAdminSearchesLogsByPeriodAdminAndAction() throws Exception {
    Cookie staff = readyStaff();
    long staffId = memberId("staff@jobis.test");
    insertLog(adminId, "MEMBER_LIST", "2026-10-01T09:00:00+09:00");
    insertLog(adminId, "MEMBER_EMAIL_VIEW", "2026-10-31T23:59:00+09:00");
    insertLog(staffId, "MEMBER_DETAIL", "2026-11-01T00:00:00+09:00");

    mockMvc
        .perform(get("/api/v1/admin/privacy-access-logs").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[0].action").value("MEMBER_DETAIL"))
        .andExpect(jsonPath("$.items[0].adminNickname").value("운영 담당"));
    mockMvc
        .perform(
            get("/api/v1/admin/privacy-access-logs")
                .param("from", "2026-10-01")
                .param("to", "2026-10-31")
                .cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(2));
    mockMvc
        .perform(
            get("/api/v1/admin/privacy-access-logs")
                .param("adminId", Long.toString(adminId))
                .param("action", "MEMBER_EMAIL_VIEW")
                .cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].adminId").value(adminId));
    mockMvc
        .perform(get("/api/v1/admin/privacy-access-logs").param("size", "2").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.hasNext").value(true));

    // 운영자와 일반 회원은 점검 기록을 볼 수 없다.
    mockMvc
        .perform(get("/api/v1/admin/privacy-access-logs").cookie(staff))
        .andExpect(status().isForbidden());
    Cookie user = signup("user@example.com", "일반회원");
    mockMvc
        .perform(get("/api/v1/admin/privacy-access-logs").cookie(user))
        .andExpect(status().isForbidden());
  }

  @Test
  void logsCannotBeChangedThroughApi() throws Exception {
    insertLog(adminId, "MEMBER_LIST", "2026-11-01T09:00:00+09:00");
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    String token = JsonPath.read(csrf.getResponse().getContentAsString(), "$.token");
    mockMvc
        .perform(
            delete("/api/v1/admin/privacy-access-logs")
                .cookie(admin, csrf.getResponse().getCookie("XSRF-TOKEN"))
                .header("X-XSRF-TOKEN", token))
        .andExpect(status().is4xxClientError());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM admin_privacy_access_log", Long.class))
        .isEqualTo(1);
  }

  @Test
  void purgeRemovesOnlyLogsOlderThanTwoYears() {
    Instant now = Instant.parse("2026-11-05T00:00:00Z");
    Instant boundary = now.atZone(ZoneId.of("Asia/Seoul")).minusYears(2).toInstant();
    insertLogAt(adminId, "MEMBER_LIST", boundary.minusSeconds(60));
    insertLogAt(adminId, "MEMBER_LIST", boundary.plusSeconds(60));

    assertThat(logService.purgeExpired(now)).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM admin_privacy_access_log", Long.class))
        .isEqualTo(1);
  }

  private static RequestPostProcessor ip() {
    return request -> {
      request.setRemoteAddr(ADMIN_IP);
      return request;
    };
  }

  private void insertLog(long admin, String action, String offsetDateTime) {
    insertLogAt(admin, action, java.time.OffsetDateTime.parse(offsetDateTime).toInstant());
  }

  private void insertLogAt(long admin, String action, Instant at) {
    jdbc.update(
        "INSERT INTO admin_privacy_access_log (admin_member_id, action, created_at) "
            + "VALUES (?, ?, ?)",
        admin,
        action,
        Timestamp.from(at));
  }

  private Cookie readyStaff() throws Exception {
    IssuedAdminAccount issued =
        accountService.issue(
            adminId,
            new IssueAdminAccountRequest(
                "staff@jobis.test", "운영 담당", "김운영", "운영팀", null));
    return readyAdmin("staff@jobis.test", issued.initialPassword());
  }

  private Cookie readyAdmin(String email, String initialPassword) throws Exception {
    if (ADMIN_EMAIL.equals(email)) {
      assertThat(accountService.bootstrap(email, initialPassword)).isTrue();
    }
    Cookie session =
        mockMvc
            .perform(
                withCsrf(
                    post("/api/v1/admin/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(
                            "{\"email\":\"%s\",\"password\":\"%s\"}"
                                .formatted(email, initialPassword)),
                    null))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getCookie("JOBIS_SESSION");
    mockMvc
        .perform(
            withCsrf(
                post("/api/v1/admin/auth/password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        "{\"currentPassword\":\"%s\",\"newPassword\":\"%s\"}"
                            .formatted(initialPassword, ADMIN_PASSWORD)),
                session))
        .andExpect(status().isNoContent());
    return session;
  }

  private Cookie signup(String email, String nickname) throws Exception {
    return mockMvc
        .perform(
            withCsrf(
                post("/api/v1/auth/signup")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {"email":"%s","password":"%s","nickname":"%s",
                         "termsAgreed":true,"privacyAgreed":true}
                        """
                            .formatted(email, USER_PASSWORD, nickname)),
                null))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getCookie("JOBIS_SESSION");
  }

  private MockHttpServletRequestBuilder withCsrf(
      MockHttpServletRequestBuilder request, Cookie session) throws Exception {
    MvcResult csrf = mockMvc.perform(get("/api/v1/auth/csrf")).andReturn();
    String token = JsonPath.read(csrf.getResponse().getContentAsString(), "$.token");
    request.cookie(csrf.getResponse().getCookie("XSRF-TOKEN")).header("X-XSRF-TOKEN", token);
    if (session != null) {
      request.cookie(session);
    }
    return request;
  }

  private long memberId(String email) {
    return jdbc.queryForObject("SELECT id FROM app_member WHERE email = ?", Long.class, email);
  }
}
