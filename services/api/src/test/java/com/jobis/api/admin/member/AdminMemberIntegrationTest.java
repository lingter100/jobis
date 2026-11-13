package com.jobis.api.admin.member;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.admin.account.AdminAccountService;
import com.jobis.api.common.privacy.PersonalDataCipher;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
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

/** 관리자 회원 목록·검색과 이용 정지·해제, 감사 로그 (WF-ADM-08). */
@SpringBootTest
@AutoConfigureMockMvc
class AdminMemberIntegrationTest {

  private static final String ADMIN_EMAIL = "admin@jobis.test";
  private static final String ADMIN_INITIAL = "initial-admin1!";
  private static final String ADMIN_PASSWORD = "changed-admin2@";
  private static final String USER_PASSWORD = "safe-password1!";

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired PersonalDataCipher cipher;
  @Autowired DataSource dataSource;
  @Autowired AdminAccountService accountService;
  @Autowired MemberSanctionService sanctionService;

  private Cookie admin;

  @BeforeEach
  void setUp() throws Exception {
    new ResourceDatabasePopulator(new ClassPathResource("admin-test-schema.sql"))
        .execute(dataSource);
    cleanDatabase();
    admin = readyAdmin();
  }

  @AfterEach
  void cleanDatabase() {
    for (String table :
        List.of(
            "member_sanction",
            "content_report",
            "inquiry",
            "admin_audit_log",
            "member_session",
            "member_oauth_identity",
            "member_credential",
            "app_member")) {
      jdbc.update("DELETE FROM " + table);
    }
  }

  @Test
  void listsOnlyUsersWithSearchAndStatusFilter() throws Exception {
    signup("first@example.com", "첫회원");
    signup("second@example.com", "둘째회원");
    long third = memberId(signup("third@example.com", "세번째"));
    jdbc.update("UPDATE app_member SET status = 'SUSPENDED' WHERE id = ?", third);

    mockMvc
        .perform(get("/api/v1/admin/members").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[0].email").value("th**@example.com"))
        .andExpect(jsonPath("$.items[0].role").value("USER"))
        .andExpect(jsonPath("$.items[0].passwordHash").doesNotExist())
        .andExpect(jsonPath("$.hasNext").value(false));
    mockMvc
        .perform(get("/api/v1/admin/members").param("query", "SECOND").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].nickname").value("둘째회원"));
    mockMvc
        .perform(get("/api/v1/admin/members").param("query", "첫").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].email").value("fi**@example.com"));
    mockMvc
        .perform(get("/api/v1/admin/members").param("query", "%").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(0));
    mockMvc
        .perform(get("/api/v1/admin/members?status=SUSPENDED").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(third));
    mockMvc
        .perform(get("/api/v1/admin/members?size=2").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(2))
        .andExpect(jsonPath("$.hasNext").value(true));
  }

  @Test
  void suspendBlocksLoginAndSessionUntilUnsuspended() throws Exception {
    Cookie user = signup("user@example.com", "정지회원");
    long userId = memberId(user);

    mockMvc.perform(suspend(userId, "  ")).andExpect(status().isBadRequest());
    mockMvc
        .perform(suspend(userId, "광고 도배"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("SUSPENDED"))
        .andExpect(jsonPath("$.suspendReason").value("광고 도배"))
        .andExpect(jsonPath("$.suspendedAt").isNotEmpty());
    mockMvc.perform(suspend(userId, "다시")).andExpect(status().isConflict());

    mockMvc.perform(get("/api/v1/auth/me").cookie(user)).andExpect(status().isUnauthorized());
    mockMvc
        .perform(login("user@example.com"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ACCOUNT_SUSPENDED"))
        .andExpect(jsonPath("$.message").value(containsString("광고 도배")))
        .andExpect(jsonPath("$.message").value(containsString("영구")))
        .andExpect(jsonPath("$.details.reason").value("광고 도배"))
        .andExpect(jsonPath("$.details.suspendedUntil").doesNotExist());

    mockMvc
        .perform(unsuspend(userId, null))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("ACTIVE"))
        .andExpect(jsonPath("$.suspendReason").doesNotExist());
    mockMvc.perform(unsuspend(userId, null)).andExpect(status().isConflict());
    mockMvc.perform(login("user@example.com")).andExpect(status().isOk());

    List<Map<String, Object>> suspends = audits("MEMBER_SUSPEND");
    assertThat(suspends).hasSize(1);
    assertThat(suspends.get(0).get("target_id")).isEqualTo(Long.toString(userId));
    assertThat(suspends.get(0).get("reason")).isEqualTo("광고 도배");
    assertThat(suspends.get(0).get("detail_json").toString()).contains("SUSPENDED");
    assertThat(audits("MEMBER_UNSUSPEND")).hasSize(1);
  }

  @Test
  void adminAccountsAreSuspendedAndReactivatedOnlyOnAccountScreen() throws Exception {
    MvcResult issued =
        mockMvc
            .perform(
                withCsrf(
                    post("/api/v1/admin/accounts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(
                            "{\"email\":\"second-admin@jobis.test\",\"name\":\"둘째관리자\","
                                + "\"realName\":\"김둘째\",\"department\":\"운영팀\"}"),
                    admin))
            .andExpect(status().isCreated())
            .andReturn();
    long otherAdmin =
        ((Number) JsonPath.read(issued.getResponse().getContentAsString(), "$.id")).longValue();

    mockMvc
        .perform(get("/api/v1/admin/members").cookie(admin))
        .andExpect(jsonPath("$.items.length()").value(0));
    mockMvc
        .perform(suspend(otherAdmin, "퇴사"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_USE_ACCOUNT_SCREEN"));

    mockMvc
        .perform(
            withCsrf(
                post("/api/v1/admin/accounts/" + otherAdmin + "/suspend")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"reason\":\"휴직\"}"),
                admin))
        .andExpect(status().isOk());
    mockMvc
        .perform(unsuspend(otherAdmin, "복직"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_USE_ACCOUNT_SCREEN"));
    assertThat(audits("MEMBER_UNSUSPEND")).isEmpty();

    mockMvc
        .perform(
            withCsrf(
                post("/api/v1/admin/accounts/" + otherAdmin + "/unsuspend")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"reason\":\"복직\"}"),
                admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("ACTIVE"));
    assertThat(audits("MEMBER_UNSUSPEND").get(0).get("reason")).isEqualTo("복직");
  }

  @Test
  void emailIsMaskedEverywhereExceptRevealApi() throws Exception {
    Cookie user = signup("user1@example.com", "가림회원");
    long userId = memberId(user);

    mockMvc
        .perform(get("/api/v1/admin/members/" + userId).cookie(admin))
        .andExpect(jsonPath("$.email").value("us**@example.com"));
    mockMvc
        .perform(suspend(userId, "SUSPEND_3D", "광고"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.email").value("us**@example.com"));
    mockMvc
        .perform(get("/api/v1/admin/members/" + userId + "/detail").cookie(admin))
        .andExpect(jsonPath("$.member.email").value("us**@example.com"));
    mockMvc
        .perform(get("/api/v1/admin/members/" + userId + "/email").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.email").value("user1@example.com"));

    Cookie other = signup("other@example.com", "다른회원");
    mockMvc
        .perform(get("/api/v1/admin/members/" + userId + "/email").cookie(other))
        .andExpect(status().isForbidden());
    mockMvc
        .perform(get("/api/v1/admin/members/" + userId + "/email"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void warningIsRecordedWithoutRestrictingTheMember() throws Exception {
    Cookie user = signup("warn@example.com", "경고회원");
    long userId = memberId(user);

    mockMvc
        .perform(suspend(userId, "WARNING", "욕설 주의"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("ACTIVE"))
        .andExpect(jsonPath("$.suspendedUntil").doesNotExist());
    mockMvc.perform(get("/api/v1/auth/me").cookie(user)).andExpect(status().isOk());
    mockMvc.perform(login("warn@example.com")).andExpect(status().isOk());

    assertThat(audits("MEMBER_WARN"))
        .singleElement()
        .satisfies(row -> assertThat(row.get("reason")).isEqualTo("욕설 주의"));
    assertThat(audits("MEMBER_SUSPEND")).isEmpty();
    assertThat(sanctions(userId))
        .singleElement()
        .satisfies(
            row -> {
              assertThat(row.get("sanction_type")).isEqualTo("WARNING");
              assertThat(row.get("ends_at")).isNull();
              assertThat(row.get("released_at")).isNull();
            });
  }

  @Test
  void periodSuspensionIsReplacedButPermanentMustBeReleasedFirst() throws Exception {
    Cookie user = signup("period@example.com", "기간회원");
    long userId = memberId(user);
    Instant before = Instant.now();

    mockMvc
        .perform(suspend(userId, "SUSPEND_7D", "도배"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("SUSPENDED"));
    Instant until = suspendedUntil(userId);
    assertThat(until)
        .isBetween(
            before.plus(Duration.ofDays(7)).minusSeconds(2),
            Instant.now().plus(Duration.ofDays(7)).plusSeconds(2));
    mockMvc
        .perform(login("period@example.com"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ACCOUNT_SUSPENDED"))
        .andExpect(jsonPath("$.message").value(containsString("까지(한국 시간)")))
        .andExpect(jsonPath("$.details.suspendedUntil").exists());

    mockMvc.perform(suspend(userId, "SUSPEND_3D", "재발")).andExpect(status().isOk());
    assertThat(suspendedUntil(userId)).isBefore(until);
    List<Map<String, Object>> rows = sanctions(userId);
    assertThat(rows).hasSize(2);
    assertThat(rows.get(0).get("release_reason")).isEqualTo("새 정지로 대체");
    assertThat(rows.get(0).get("released_at")).isNotNull();
    assertThat(rows.get(1).get("sanction_type")).isEqualTo("SUSPEND_3D");
    assertThat(rows.get(1).get("released_at")).isNull();
    assertThat(audits("MEMBER_SUSPEND").get(1).get("detail_json").toString())
        .contains("SUSPEND_3D", "replacedSanctionId");

    mockMvc.perform(suspend(userId, "PERMANENT", "상습")).andExpect(status().isOk());
    assertThat(suspendedUntil(userId)).isNull();
    mockMvc
        .perform(suspend(userId, "SUSPEND_3D", "다시 기간으로"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("MEMBER_PERMANENTLY_SUSPENDED"));

    mockMvc.perform(unsuspend(userId, "이의 수용")).andExpect(status().isOk());
    assertThat(sanctions(userId).get(2).get("release_reason")).isEqualTo("이의 수용");
    assertThat(sanctions(userId).get(2).get("released_by")).isNotNull();
  }

  @Test
  void expiredSuspensionsAreReleasedBySchedulerAndAtLogin() throws Exception {
    long scheduled = memberId(signup("auto@example.com", "자동해제"));
    long atLogin = memberId(signup("login@example.com", "로그인해제"));
    mockMvc.perform(suspend(scheduled, "SUSPEND_3D", "도배")).andExpect(status().isOk());
    mockMvc.perform(suspend(atLogin, "SUSPEND_3D", "도배")).andExpect(status().isOk());

    // 자동 해제 작업: 종료 시각 직전에는 그대로, 지나면 해제
    Instant until = suspendedUntil(scheduled);
    assertThat(sanctionService.releaseExpired(until.minusSeconds(1))).isZero();
    assertThat(sanctionService.releaseExpired(until.plusSeconds(1))).isEqualTo(2);
    assertThat(statusOf(scheduled)).isEqualTo("ACTIVE");
    assertThat(sanctions(scheduled).get(0).get("release_reason")).isEqualTo("기간 만료");
    assertThat(sanctions(scheduled).get(0).get("released_by")).isNull();
    mockMvc.perform(login("auto@example.com")).andExpect(status().isOk());

    // 작업 주기 사이에 기간이 끝났으면 로그인할 때 바로 해제한다.
    long again = memberId(signup("again@example.com", "다시정지"));
    mockMvc.perform(suspend(again, "SUSPEND_3D", "도배")).andExpect(status().isOk());
    Timestamp past = Timestamp.from(Instant.now().minus(Duration.ofMinutes(1)));
    jdbc.update("UPDATE app_member SET suspended_until = ? WHERE id = ?", past, again);
    jdbc.update("UPDATE member_sanction SET ends_at = ? WHERE member_id = ?", past, again);
    mockMvc.perform(login("again@example.com")).andExpect(status().isOk());
    assertThat(statusOf(again)).isEqualTo("ACTIVE");
    assertThat(sanctions(again).get(0).get("release_reason")).isEqualTo("기간 만료");
  }

  @Test
  void detailShowsSanctionsReceivedReportsAndInquiriesWithoutBodies() throws Exception {
    Cookie user = signup("detail@example.com", "상세회원");
    long userId = memberId(user);
    long reporter = memberId(signup("reporter@example.com", "신고자"));
    mockMvc.perform(suspend(userId, "WARNING", "첫 경고")).andExpect(status().isOk());
    mockMvc.perform(suspend(userId, "SUSPEND_7D", "두 번째")).andExpect(status().isOk());
    Timestamp now = Timestamp.from(Instant.now());
    jdbc.update(
        "INSERT INTO content_report (target_type, target_id, reporter_id, reason, status, "
            + "created_at, updated_at) VALUES ('MEMBER', ?, ?, '사칭 계정', 'RECEIVED', ?, ?)",
        userId, reporter, now, now);
    jdbc.update(
        "INSERT INTO content_report (target_type, target_id, reporter_id, reason, status, "
            + "created_at, updated_at) VALUES ('MEMBER', ?, ?, '다른 사람 신고', 'RECEIVED', ?, ?)",
        reporter, userId, now, now);
    jdbc.update(
        "INSERT INTO inquiry (inquiry_no, member_id, client_request_id, inquiry_type, content_enc, "
            + "status, privacy_agreed_at, created_at, updated_at) VALUES "
            + "('INQ-20261105-0001', ?, ?, 'SERVICE', ?, 'RECEIVED', ?, ?, ?)",
        userId, UUID.randomUUID().toString(), cipher.encrypt("비밀 문의 본문"), now, now, now);

    mockMvc
        .perform(get("/api/v1/admin/members/" + userId + "/detail").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.member.id").value(userId))
        .andExpect(jsonPath("$.member.status").value("SUSPENDED"))
        .andExpect(jsonPath("$.sanctions.length()").value(2))
        .andExpect(jsonPath("$.sanctions[0].type").value("SUSPEND_7D"))
        .andExpect(jsonPath("$.sanctions[0].createdByNickname").value("admin"))
        .andExpect(jsonPath("$.sanctions[0].endsAt").exists())
        .andExpect(jsonPath("$.sanctions[1].type").value("WARNING"))
        .andExpect(jsonPath("$.receivedReports.length()").value(1))
        .andExpect(jsonPath("$.receivedReports[0].reason").value("사칭 계정"))
        .andExpect(jsonPath("$.receivedReports[0].targetType").value("MEMBER"))
        .andExpect(jsonPath("$.receivedReports[0].reporterId").doesNotExist())
        .andExpect(jsonPath("$.inquiries.length()").value(1))
        .andExpect(jsonPath("$.inquiries[0].inquiryNo").value("INQ-20261105-0001"))
        .andExpect(jsonPath("$.inquiries[0].content").doesNotExist());
    String body =
        mockMvc
            .perform(get("/api/v1/admin/members/" + userId + "/detail").cookie(admin))
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(body).doesNotContain("비밀 문의 본문", "detail@example.com");
  }

  @Test
  void usersCannotUseMemberAdminApi() throws Exception {
    Cookie user = signup("user@example.com", "일반회원");
    mockMvc.perform(get("/api/v1/admin/members").cookie(user)).andExpect(status().isForbidden());
    mockMvc
        .perform(
            withCsrf(
                post("/api/v1/admin/members/" + memberId(user) + "/suspend")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"reason\":\"셀프\"}"),
                user))
        .andExpect(status().isForbidden());
    mockMvc
        .perform(get("/api/v1/admin/members/999999").cookie(admin))
        .andExpect(status().isNotFound());
  }

  private MockHttpServletRequestBuilder suspend(long memberId, String reason) throws Exception {
    return withCsrf(
        post("/api/v1/admin/members/" + memberId + "/suspend")
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"reason\":\"%s\"}".formatted(reason)),
        admin);
  }

  private MockHttpServletRequestBuilder suspend(long memberId, String type, String reason)
      throws Exception {
    return withCsrf(
        post("/api/v1/admin/members/" + memberId + "/suspend")
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"type\":\"%s\",\"reason\":\"%s\"}".formatted(type, reason)),
        admin);
  }

  private List<Map<String, Object>> sanctions(long memberId) {
    return jdbc.queryForList(
        "SELECT sanction_type, ends_at, released_at, released_by, release_reason "
            + "FROM member_sanction WHERE member_id = ? ORDER BY id",
        memberId);
  }

  private Instant suspendedUntil(long memberId) {
    Timestamp value =
        jdbc.queryForObject(
            "SELECT suspended_until FROM app_member WHERE id = ?", Timestamp.class, memberId);
    return value == null ? null : value.toInstant();
  }

  private String statusOf(long memberId) {
    return jdbc.queryForObject(
        "SELECT status FROM app_member WHERE id = ?", String.class, memberId);
  }

  private MockHttpServletRequestBuilder unsuspend(long memberId, String reason) throws Exception {
    MockHttpServletRequestBuilder request =
        post("/api/v1/admin/members/" + memberId + "/unsuspend");
    if (reason != null) {
      request
          .contentType(MediaType.APPLICATION_JSON)
          .content("{\"reason\":\"%s\"}".formatted(reason));
    }
    return withCsrf(request, admin);
  }

  private MockHttpServletRequestBuilder login(String email) throws Exception {
    return withCsrf(
        post("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, USER_PASSWORD)),
        null);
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

  private List<Map<String, Object>> audits(String action) {
    return jdbc.queryForList(
        "SELECT target_id, reason, detail_json FROM admin_audit_log WHERE action = ? ORDER BY id",
        action);
  }

  private long memberId(Cookie session) throws Exception {
    MvcResult me =
        mockMvc
            .perform(get("/api/v1/auth/me").cookie(session))
            .andExpect(status().isOk())
            .andReturn();
    return ((Number) JsonPath.read(me.getResponse().getContentAsString(), "$.id")).longValue();
  }

  private Cookie readyAdmin() throws Exception {
    assertThat(accountService.bootstrap(ADMIN_EMAIL, ADMIN_INITIAL)).isTrue();
    Cookie session =
        mockMvc
            .perform(
                withCsrf(
                    post("/api/v1/admin/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(
                            "{\"email\":\"%s\",\"password\":\"%s\"}"
                                .formatted(ADMIN_EMAIL, ADMIN_INITIAL)),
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
                            .formatted(ADMIN_INITIAL, ADMIN_PASSWORD)),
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
}
