package com.jobis.api.admin.member;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.admin.account.AdminAccountService;
import jakarta.servlet.http.Cookie;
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
  @Autowired DataSource dataSource;
  @Autowired AdminAccountService accountService;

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
        .andExpect(jsonPath("$.items[0].email").value("third@example.com"))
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
        .andExpect(jsonPath("$.items[0].email").value("first@example.com"));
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
        .andExpect(jsonPath("$.code").value("ACCOUNT_UNAVAILABLE"));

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
