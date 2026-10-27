package com.jobis.api.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.admin.account.AdminAccountService;
import com.jobis.api.auth.domain.MemberRole;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.service.PasswordPolicy;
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

/** 관리자 권한 검사·관리자 로그인·첫 로그인 비밀번호 변경·계정 발급·이용 중지·감사 로그 (WF-ADM-01, ADR-0060). */
@SpringBootTest
@AutoConfigureMockMvc
class AdminAccessIntegrationTest {

  private static final String ADMIN_EMAIL = "admin@jobis.test";
  private static final String ADMIN_INITIAL = "initial-admin1!";
  private static final String ADMIN_CHANGED = "changed-admin2@";

  @Autowired MockMvc mockMvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired DataSource dataSource;
  @Autowired AdminAccountService accountService;
  @Autowired MemberRepository memberRepository;
  @Autowired MemberCredentialRepository credentialRepository;

  @BeforeEach
  void setUp() {
    new ResourceDatabasePopulator(new ClassPathResource("admin-test-schema.sql"))
        .execute(dataSource);
    cleanDatabase();
  }

  /** 다른 테스트가 회원을 지울 수 있도록 감사 로그를 남기지 않는다. */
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
  void adminApiRejectsAnonymousAndGeneralMembers() throws Exception {
    mockMvc
        .perform(get("/api/v1/admin/accounts"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("AUTHENTICATION_REQUIRED"));

    Cookie user = signupUser("user@example.com", "일반회원");
    mockMvc
        .perform(get("/api/v1/admin/accounts").cookie(user))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
  }

  @Test
  void loginEndpointsAcceptOnlyTheirOwnAccountType() throws Exception {
    signupUser("user@example.com", "일반회원");
    bootstrapAdmin();

    mockMvc
        .perform(login("/api/v1/admin/auth/login", "user@example.com", "safe-password1!"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_REQUIRED"));
    mockMvc
        .perform(login("/api/v1/auth/login", ADMIN_EMAIL, ADMIN_INITIAL))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ADMIN_LOGIN_REQUIRED"));
    mockMvc
        .perform(login("/api/v1/admin/auth/login", ADMIN_EMAIL, "wrong-password1!"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));
  }

  @Test
  void bootstrapCreatesFirstAdminOnlyOnceAndNeverPromotesMembers() {
    signupUser("taken@example.com", "먼저가입");
    assertThat(accountService.bootstrap("taken@example.com", ADMIN_INITIAL)).isFalse();
    assertThat(memberRepository.findByEmailIgnoreCase("taken@example.com").orElseThrow().getRole())
        .isEqualTo(MemberRole.USER);
    assertThat(accountService.bootstrap(ADMIN_EMAIL, "weak")).isFalse();

    assertThat(accountService.bootstrap(" Admin@Jobis.test ", ADMIN_INITIAL)).isTrue();
    assertThat(accountService.bootstrap("second@jobis.test", ADMIN_INITIAL)).isFalse();

    var admin = memberRepository.findByEmailIgnoreCase(ADMIN_EMAIL).orElseThrow();
    assertThat(admin.getRole()).isEqualTo(MemberRole.ADMIN);
    assertThat(admin.getNickname()).isEqualTo("admin");
    assertThat(credentialRepository.findById(admin.getId()).orElseThrow().isPasswordChangeRequired())
        .isTrue();
    assertThat(memberRepository.findByRoleOrderByIdAsc(MemberRole.ADMIN)).hasSize(1);
    assertThat(auditRows("ADMIN_BOOTSTRAP"))
        .singleElement()
        .satisfies(
            row -> {
              assertThat(row.get("actor_member_id")).isEqualTo(admin.getId());
              assertThat(row.get("target_id")).isEqualTo(admin.getId().toString());
            });
  }

  @Test
  void initialPasswordMustBeChangedBeforeUsingAdminApi() throws Exception {
    bootstrapAdmin();
    MvcResult login =
        mockMvc
            .perform(login("/api/v1/admin/auth/login", ADMIN_EMAIL, ADMIN_INITIAL))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.role").value("ADMIN"))
            .andExpect(jsonPath("$.passwordChangeRequired").value(true))
            .andReturn();
    Cookie admin = login.getResponse().getCookie("JOBIS_SESSION");

    mockMvc
        .perform(get("/api/v1/admin/accounts").cookie(admin))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
    mockMvc
        .perform(get("/api/v1/auth/me").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.passwordChangeRequired").value(true));

    mockMvc
        .perform(changePassword(admin, ADMIN_INITIAL, ADMIN_INITIAL))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("PASSWORD_REUSED"));
    mockMvc
        .perform(changePassword(admin, ADMIN_INITIAL, "weakpassword"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("WEAK_PASSWORD"));
    mockMvc
        .perform(changePassword(admin, ADMIN_INITIAL, ADMIN_CHANGED))
        .andExpect(status().isNoContent());

    mockMvc
        .perform(get("/api/v1/admin/accounts").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].email").value(ADMIN_EMAIL));
    mockMvc
        .perform(get("/api/v1/auth/me").cookie(admin))
        .andExpect(jsonPath("$.passwordChangeRequired").value(false));
  }

  @Test
  void issuedAccountGetsOneTimeInitialPasswordAndAuditLog() throws Exception {
    Cookie admin = readyAdmin();
    Long adminId = memberId(ADMIN_EMAIL);

    MvcResult issued =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/admin/accounts")
                    .cookie(admin)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {"email": "Staff@Jobis.test", "name": "운영 담당"}
                        """))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.email").value("staff@jobis.test"))
            .andExpect(jsonPath("$.nickname").value("운영 담당"))
            .andReturn();
    String initialPassword =
        JsonPath.read(issued.getResponse().getContentAsString(), "$.initialPassword");
    assertThat(PasswordPolicy.isAcceptable(initialPassword)).isTrue();

    Long staffId = memberId("staff@jobis.test");
    var credential = credentialRepository.findById(staffId).orElseThrow();
    assertThat(credential.getPasswordHash()).startsWith("$2").doesNotContain(initialPassword);
    assertThat(credential.isPasswordChangeRequired()).isTrue();
    assertThat(auditRows("ADMIN_ACCOUNT_CREATE"))
        .singleElement()
        .satisfies(
            row -> {
              assertThat(row.get("actor_member_id")).isEqualTo(adminId);
              assertThat(row.get("target_id")).isEqualTo(staffId.toString());
              assertThat(row.get("detail_json").toString()).doesNotContain(initialPassword);
            });

    mockMvc
        .perform(login("/api/v1/admin/auth/login", "staff@jobis.test", initialPassword))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.passwordChangeRequired").value(true));
    mockMvc
        .perform(
            postWithCsrf("/api/v1/admin/accounts")
                .cookie(admin)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email": "staff@jobis.test", "name": "다른 담당"}
                    """))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("EMAIL_ALREADY_EXISTS"));
  }

  @Test
  void suspendingAdminRequiresReasonBlocksLoginAndIsAudited() throws Exception {
    Cookie admin = readyAdmin();
    Long adminId = memberId(ADMIN_EMAIL);
    String staffPassword = issue(admin, "staff@jobis.test", "운영 담당");
    Long staffId = memberId("staff@jobis.test");
    Cookie staff =
        mockMvc
            .perform(login("/api/v1/admin/auth/login", "staff@jobis.test", staffPassword))
            .andReturn()
            .getResponse()
            .getCookie("JOBIS_SESSION");

    mockMvc
        .perform(suspend(admin, adminId, "본인 중지 시도"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("SELF_SUSPEND_NOT_ALLOWED"));
    mockMvc
        .perform(suspend(admin, staffId, " "))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
    assertThat(auditRows("ROLE_REVOKE")).isEmpty();

    mockMvc
        .perform(suspend(admin, staffId, "퇴사"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("SUSPENDED"));
    mockMvc
        .perform(suspend(admin, staffId, "퇴사"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_NOT_ACTIVE"));
    assertThat(auditRows("ROLE_REVOKE"))
        .singleElement()
        .satisfies(
            row -> {
              assertThat(row.get("actor_member_id")).isEqualTo(adminId);
              assertThat(row.get("target_id")).isEqualTo(staffId.toString());
              assertThat(row.get("reason")).isEqualTo("퇴사");
            });

    mockMvc.perform(get("/api/v1/auth/me").cookie(staff)).andExpect(status().isUnauthorized());
    mockMvc
        .perform(login("/api/v1/admin/auth/login", "staff@jobis.test", staffPassword))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ACCOUNT_UNAVAILABLE"));
  }

  @Test
  void adminAccountCannotLinkGoogle() throws Exception {
    Cookie admin = readyAdmin();
    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/google/link")
                .cookie(admin)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"credential": "unused", "password": "%s"}
                    """
                        .formatted(ADMIN_CHANGED)))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("GOOGLE_LINK_NOT_ALLOWED"));
  }

  private void bootstrapAdmin() {
    assertThat(accountService.bootstrap(ADMIN_EMAIL, ADMIN_INITIAL)).isTrue();
  }

  /** 첫 관리자를 만들고 초기 비밀번호까지 바꾼 세션. */
  private Cookie readyAdmin() throws Exception {
    bootstrapAdmin();
    Cookie admin =
        mockMvc
            .perform(login("/api/v1/admin/auth/login", ADMIN_EMAIL, ADMIN_INITIAL))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getCookie("JOBIS_SESSION");
    mockMvc
        .perform(changePassword(admin, ADMIN_INITIAL, ADMIN_CHANGED))
        .andExpect(status().isNoContent());
    return admin;
  }

  private String issue(Cookie admin, String email, String name) throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/admin/accounts")
                    .cookie(admin)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {"email": "%s", "name": "%s"}
                        """
                            .formatted(email, name)))
            .andExpect(status().isCreated())
            .andReturn();
    return JsonPath.read(result.getResponse().getContentAsString(), "$.initialPassword");
  }

  private MockHttpServletRequestBuilder suspend(Cookie admin, Long memberId, String reason)
      throws Exception {
    return postWithCsrf("/api/v1/admin/accounts/" + memberId + "/suspend")
        .cookie(admin)
        .contentType(MediaType.APPLICATION_JSON)
        .content(
            """
            {"reason": "%s"}
            """
                .formatted(reason));
  }

  private MockHttpServletRequestBuilder changePassword(
      Cookie session, String current, String next) throws Exception {
    return postWithCsrf("/api/v1/admin/auth/password")
        .cookie(session)
        .contentType(MediaType.APPLICATION_JSON)
        .content(
            """
            {"currentPassword": "%s", "newPassword": "%s"}
            """
                .formatted(current, next));
  }

  private MockHttpServletRequestBuilder login(String path, String email, String password)
      throws Exception {
    return postWithCsrf(path)
        .contentType(MediaType.APPLICATION_JSON)
        .content(
            """
            {"email": "%s", "password": "%s"}
            """
                .formatted(email, password));
  }

  private Cookie signupUser(String email, String nickname) {
    try {
      return mockMvc
          .perform(
              postWithCsrf("/api/v1/auth/signup")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(
                      """
                      {
                        "email": "%s",
                        "password": "safe-password1!",
                        "nickname": "%s",
                        "termsAgreed": true,
                        "privacyAgreed": true
                      }
                      """
                          .formatted(email, nickname)))
          .andExpect(status().isOk())
          .andReturn()
          .getResponse()
          .getCookie("JOBIS_SESSION");
    } catch (Exception exception) {
      throw new IllegalStateException(exception);
    }
  }

  private Long memberId(String email) {
    return memberRepository.findByEmailIgnoreCase(email).orElseThrow().getId();
  }

  private List<Map<String, Object>> auditRows(String action) {
    return jdbc.queryForList(
        "SELECT actor_member_id, target_id, reason, detail_json FROM admin_audit_log WHERE action = ?",
        action);
  }

  private MockHttpServletRequestBuilder postWithCsrf(String path) throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return post(path).cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }
}
