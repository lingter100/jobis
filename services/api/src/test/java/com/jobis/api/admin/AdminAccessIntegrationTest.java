package com.jobis.api.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.admin.AdminException;
import com.jobis.api.admin.account.AdminAccountService;
import com.jobis.api.admin.account.AdminLevel;
import com.jobis.api.auth.domain.MemberRole;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.service.AccountWithdrawalService;
import com.jobis.api.auth.service.PasswordPolicy;
import com.jobis.api.auth.web.AccountWithdrawalRequest;
import jakarta.servlet.http.Cookie;
import java.util.List;
import java.util.Map;
import org.assertj.core.api.Assertions;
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

/**
 * 관리자 권한 검사·관리자 로그인·첫 로그인 비밀번호 변경·계정 발급·이용 중지·권한 단계·해지·감사 로그 (WF-ADM-01, ADR-0072·0090).
 */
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
  @Autowired AccountWithdrawalService withdrawalService;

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
        .andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"))
        .andExpect(jsonPath("$.message").value("초기 비밀번호를 먼저 변경해 주세요."));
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
  void changingAdminPasswordKeepsCurrentSessionAndRevokesOtherSessions() throws Exception {
    Cookie current = readyAdmin();
    Cookie otherDevice =
        mockMvc
            .perform(login("/api/v1/admin/auth/login", ADMIN_EMAIL, ADMIN_CHANGED))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getCookie("JOBIS_SESSION");
    Cookie otherAdmin = readyStaff(current, "staff@jobis.test", "운영 담당");
    String next = "changed-again3#";

    mockMvc.perform(changePassword(current, ADMIN_CHANGED, next)).andExpect(status().isNoContent());

    mockMvc.perform(get("/api/v1/auth/me").cookie(current)).andExpect(status().isOk());
    mockMvc.perform(get("/api/v1/admin/accounts").cookie(current)).andExpect(status().isOk());
    mockMvc
        .perform(get("/api/v1/auth/me").cookie(otherDevice))
        .andExpect(status().isUnauthorized());
    mockMvc.perform(get("/api/v1/auth/me").cookie(otherAdmin)).andExpect(status().isOk());
    mockMvc
        .perform(login("/api/v1/admin/auth/login", ADMIN_EMAIL, next))
        .andExpect(status().isOk());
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
                        {"email": "Staff@Jobis.test", "name": "운영 담당",
                         "realName": "김운영", "department": "운영팀 매니저"}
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
        .perform(get("/api/v1/admin/accounts").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].level").value("SUPER"))
        .andExpect(jsonPath("$[1].level").value("OPERATOR"))
        .andExpect(jsonPath("$[1].realName").value("김운영"))
        .andExpect(jsonPath("$[1].department").value("운영팀 매니저"))
        .andExpect(jsonPath("$[1].status").value("ACTIVE"));
    // 실명은 DB에 암호문으로 저장한다 (ADR-0159).
    assertThat(
            jdbc.queryForList(
                "SELECT real_name_enc FROM admin_profile WHERE real_name_enc IS NOT NULL",
                String.class))
        .isNotEmpty()
        .allSatisfy(value -> assertThat(value).startsWith("v1:").doesNotContain("김운영"));
    mockMvc
        .perform(login("/api/v1/admin/auth/login", "staff@jobis.test", initialPassword))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.passwordChangeRequired").value(true))
        .andExpect(jsonPath("$.adminLevel").value("OPERATOR"));
    mockMvc
        .perform(
            postWithCsrf("/api/v1/admin/accounts")
                .cookie(admin)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email": "staff@jobis.test", "name": "다른 담당",
                     "realName": "이다른", "department": "운영팀"}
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
  void issueRequiresRealNameAndDepartment() throws Exception {
    Cookie admin = readyAdmin();
    mockMvc
        .perform(
            postWithCsrf("/api/v1/admin/accounts")
                .cookie(admin)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email": "staff@jobis.test", "name": "운영 담당", "workPhone": "연락처"}
                    """))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.realName").exists())
        .andExpect(jsonPath("$.details.department").exists())
        .andExpect(jsonPath("$.details.workPhone").exists());
  }

  @Test
  void operatorCannotUseAdminAccountApiButKeepsOtherAdminWork() throws Exception {
    Cookie admin = readyAdmin();
    mockMvc
        .perform(get("/api/v1/auth/me").cookie(admin))
        .andExpect(jsonPath("$.adminLevel").value("SUPER"));
    Cookie staff = readyStaff(admin, "staff@jobis.test", "운영 담당");

    mockMvc
        .perform(get("/api/v1/auth/me").cookie(staff))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.adminLevel").value("OPERATOR"));
    mockMvc
        .perform(get("/api/v1/admin/accounts").cookie(staff))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    mockMvc
        .perform(suspend(staff, memberId(ADMIN_EMAIL), "권한 없음"))
        .andExpect(status().isForbidden());
    mockMvc.perform(get("/api/v1/admin/notices").cookie(staff)).andExpect(status().isOk());
    mockMvc.perform(get("/api/v1/admin/members").cookie(staff)).andExpect(status().isOk());
  }

  @Test
  void superAdminChangesLevelButNotOwnAndKeepsAtLeastOneSuper() throws Exception {
    Cookie admin = readyAdmin();
    Long adminId = memberId(ADMIN_EMAIL);
    Cookie staff = readyStaff(admin, "staff@jobis.test", "운영 담당");
    Long staffId = memberId("staff@jobis.test");

    mockMvc
        .perform(changeLevel(admin, adminId, "OPERATOR"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("SELF_LEVEL_CHANGE_NOT_ALLOWED"));
    mockMvc
        .perform(changeLevel(admin, staffId, "OWNER"))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(changeLevel(admin, staffId, "SUPER"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.level").value("SUPER"));
    assertThat(auditRows("ADMIN_LEVEL_CHANGE"))
        .singleElement()
        .satisfies(
            row -> {
              assertThat(row.get("actor_member_id")).isEqualTo(adminId);
              assertThat(row.get("target_id")).isEqualTo(staffId.toString());
              assertThat(row.get("detail_json").toString()).contains("OPERATOR", "SUPER");
            });
    // 권한은 매 요청 세션에서 다시 읽으므로 다시 로그인하지 않아도 바로 반영된다.
    mockMvc.perform(get("/api/v1/admin/accounts").cookie(staff)).andExpect(status().isOk());

    mockMvc
        .perform(changeLevel(staff, adminId, "OPERATOR"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.level").value("OPERATOR"));
    mockMvc
        .perform(get("/api/v1/admin/accounts").cookie(admin))
        .andExpect(status().isForbidden());

    // 화면·보안 설정을 거치지 않은 동시 요청에서도 마지막 최고 관리자는 내릴 수 없다.
    Assertions.assertThatThrownBy(
            () -> accountService.changeLevel(adminId, staffId, AdminLevel.OPERATOR))
        .isInstanceOfSatisfying(
            AdminException.class, error -> assertThat(error.getCode()).isEqualTo("LAST_SUPER_ADMIN"));
    Assertions.assertThatThrownBy(() -> accountService.revoke(adminId, staffId, "퇴사"))
        .isInstanceOfSatisfying(
            AdminException.class, error -> assertThat(error.getCode()).isEqualTo("LAST_SUPER_ADMIN"));
    Assertions.assertThatThrownBy(() -> accountService.suspend(adminId, staffId, "휴직"))
        .isInstanceOfSatisfying(
            AdminException.class, error -> assertThat(error.getCode()).isEqualTo("LAST_SUPER_ADMIN"));
  }

  @Test
  void revokedAdminCannotLoginOrBeRestored() throws Exception {
    Cookie admin = readyAdmin();
    Long adminId = memberId(ADMIN_EMAIL);
    Cookie staff = readyStaff(admin, "staff@jobis.test", "운영 담당");
    Long staffId = memberId("staff@jobis.test");

    mockMvc
        .perform(revoke(admin, adminId, "본인 해지 시도"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("SELF_REVOKE_NOT_ALLOWED"));
    mockMvc
        .perform(revoke(admin, staffId, " "))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));

    mockMvc
        .perform(revoke(admin, staffId, "퇴사"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("REVOKED"))
        .andExpect(jsonPath("$.revokedAt").exists())
        .andExpect(jsonPath("$.realName").value("실명운영 담당"))
        .andExpect(jsonPath("$.workPhone").doesNotExist());
    // 해지하면 업무 연락처 암호문도 지운다 (ADR-0090, ADR-0159).
    assertThat(
            jdbc.queryForObject(
                "SELECT work_phone_enc FROM admin_profile WHERE member_id = ?",
                String.class,
                staffId))
        .isNull();
    assertThat(auditRows("ADMIN_ACCOUNT_REVOKE"))
        .singleElement()
        .satisfies(
            row -> {
              assertThat(row.get("actor_member_id")).isEqualTo(adminId);
              assertThat(row.get("reason")).isEqualTo("퇴사");
            });

    mockMvc.perform(get("/api/v1/auth/me").cookie(staff)).andExpect(status().isUnauthorized());
    mockMvc
        .perform(login("/api/v1/admin/auth/login", "staff@jobis.test", ADMIN_CHANGED))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ACCOUNT_UNAVAILABLE"));
    for (MockHttpServletRequestBuilder request :
        List.of(
            unsuspend(admin, staffId),
            changeLevel(admin, staffId, "SUPER"),
            revoke(admin, staffId, "다시"),
            suspend(admin, staffId, "다시"))) {
      mockMvc
          .perform(request)
          .andExpect(status().isConflict())
          .andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_REVOKED"));
    }
  }

  @Test
  void suspendedAdminIsRestoredOnAccountScreen() throws Exception {
    Cookie admin = readyAdmin();
    readyStaff(admin, "staff@jobis.test", "운영 담당");
    Long staffId = memberId("staff@jobis.test");

    mockMvc
        .perform(unsuspend(admin, staffId))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_NOT_SUSPENDED"));
    mockMvc.perform(suspend(admin, staffId, "휴직")).andExpect(status().isOk());
    mockMvc
        .perform(unsuspend(admin, staffId))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("ACTIVE"));
    mockMvc
        .perform(login("/api/v1/admin/auth/login", "staff@jobis.test", ADMIN_CHANGED))
        .andExpect(status().isOk());
  }

  @Test
  void adminCannotUseUserAccountFeaturesOrWithdraw() throws Exception {
    Cookie admin = readyAdmin();
    Long adminId = memberId(ADMIN_EMAIL);

    for (MockHttpServletRequestBuilder request :
        List.of(
            withCsrf(patch("/api/v1/account"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\": \"새이름\"}"),
            postWithCsrf("/api/v1/account/email-verification"),
            postWithCsrf("/api/v1/account/password")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"currentPassword\": \"%s\", \"newPassword\": \"another-admin3#\"}"
                        .formatted(ADMIN_CHANGED)),
            postWithCsrf("/api/v1/account/withdrawal")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"password\": \"%s\", \"confirmation\": \"회원 탈퇴\"}"
                        .formatted(ADMIN_CHANGED)))) {
      mockMvc
          .perform(request.cookie(admin))
          .andExpect(status().isForbidden())
          .andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_FEATURE_NOT_ALLOWED"));
    }

    // 컨트롤러를 거치지 않아도 탈퇴 서비스가 관리자 계정을 거부한다.
    Assertions.assertThatThrownBy(
            () ->
                withdrawalService.withdraw(
                    adminId, new AccountWithdrawalRequest(ADMIN_CHANGED, null, "회원 탈퇴")))
        .isInstanceOfSatisfying(
            AuthException.class,
            error -> assertThat(error.getCode()).isEqualTo("ADMIN_ACCOUNT_FEATURE_NOT_ALLOWED"));
    var member = memberRepository.findById(adminId).orElseThrow();
    assertThat(member.getNickname()).isEqualTo("admin");
    assertThat(member.getDeletedAt()).isNull();
    mockMvc.perform(get("/api/v1/auth/me").cookie(admin)).andExpect(status().isOk());
  }

  @Test
  void adminMeShowsProfileAndLetsOwnerFillRealNameOnce() throws Exception {
    Cookie admin = readyAdmin();

    mockMvc
        .perform(get("/api/v1/admin/me").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.email").value(ADMIN_EMAIL))
        .andExpect(jsonPath("$.level").value("SUPER"))
        .andExpect(jsonPath("$.realName").doesNotExist());

    mockMvc
        .perform(updateMe(admin, "\"realName\": \"김관리\", \"department\": \"운영팀\""))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.realName").value("김관리"))
        .andExpect(jsonPath("$.department").value("운영팀"));
    mockMvc
        .perform(updateMe(admin, "\"realName\": \"다른이름\", \"department\": \"운영팀\""))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("REAL_NAME_CHANGE_NOT_ALLOWED"));
    mockMvc
        .perform(updateMe(admin, "\"department\": \"운영팀장\", \"workPhone\": \"010-0000-0000\""))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.realName").value("김관리"))
        .andExpect(jsonPath("$.department").value("운영팀장"))
        .andExpect(jsonPath("$.workPhone").value("010-0000-0000"));
    // 업무 연락처는 DB에 암호문으로 저장한다 (ADR-0159).
    assertThat(
            jdbc.queryForList(
                "SELECT work_phone_enc FROM admin_profile WHERE work_phone_enc IS NOT NULL",
                String.class))
        .isNotEmpty()
        .allSatisfy(value -> assertThat(value).startsWith("v1:").doesNotContain("010-0000-0000"));
    mockMvc
        .perform(updateMe(admin, "\"department\": \" \""))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.department").exists());

    assertThat(auditRows("ADMIN_PROFILE_UPDATE"))
        .hasSize(2)
        .allSatisfy(
            row -> assertThat(row.get("detail_json").toString()).doesNotContain("010-0000-0000"));
  }

  @Test
  void adminMeListsRecentTenLogins() throws Exception {
    Cookie admin = readyAdmin();
    for (int i = 0; i < 11; i++) {
      mockMvc
          .perform(
              login("/api/v1/admin/auth/login", ADMIN_EMAIL, ADMIN_CHANGED)
                  .header("User-Agent", "TestBrowser/" + i))
          .andExpect(status().isOk());
    }

    mockMvc
        .perform(get("/api/v1/admin/me/logins").cookie(admin))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(10))
        .andExpect(jsonPath("$[0].browser").value("TestBrowser/10"))
        .andExpect(jsonPath("$[0].status").value("ACTIVE"))
        .andExpect(jsonPath("$[0].loggedInAt").exists())
        .andExpect(jsonPath("$[0].sessionTokenHash").doesNotExist());
  }

  @Test
  void superAdminEditsOtherProfilesAndOperatorCannot() throws Exception {
    Cookie admin = readyAdmin();
    Long adminId = memberId(ADMIN_EMAIL);
    Cookie staff = readyStaff(admin, "staff@jobis.test", "운영 담당");
    Long staffId = memberId("staff@jobis.test");

    mockMvc
        .perform(updateProfile(admin, staffId, "김바뀜", "고객지원팀", ""))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.realName").value("김바뀜"))
        .andExpect(jsonPath("$.department").value("고객지원팀"))
        .andExpect(jsonPath("$.workPhone").doesNotExist());
    assertThat(auditRows("ADMIN_PROFILE_UPDATE"))
        .singleElement()
        .satisfies(row -> assertThat(row.get("target_id")).isEqualTo(staffId.toString()));

    mockMvc
        .perform(updateProfile(staff, adminId, "김관리", "운영팀", ""))
        .andExpect(status().isForbidden());
    mockMvc
        .perform(get("/api/v1/admin/me").cookie(staff))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.level").value("OPERATOR"))
        .andExpect(jsonPath("$.realName").value("김바뀜"));
    mockMvc
        .perform(updateMe(staff, "\"realName\": \"김스스로\", \"department\": \"운영팀\""))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("REAL_NAME_CHANGE_NOT_ALLOWED"));

    mockMvc.perform(revoke(admin, staffId, "퇴사")).andExpect(status().isOk());
    mockMvc
        .perform(updateProfile(admin, staffId, "김바뀜", "고객지원팀", ""))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ADMIN_ACCOUNT_REVOKED"));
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
                        {"email": "%s", "name": "%s", "realName": "실명%s",
                         "department": "운영팀", "workPhone": "02-1234-5678"}
                        """
                            .formatted(email, name, name)))
            .andExpect(status().isCreated())
            .andReturn();
    return JsonPath.read(result.getResponse().getContentAsString(), "$.initialPassword");
  }

  /** 발급한 운영자 계정으로 로그인하고 초기 비밀번호를 바꾼 세션. */
  private Cookie readyStaff(Cookie admin, String email, String name) throws Exception {
    String initial = issue(admin, email, name);
    Cookie staff =
        mockMvc
            .perform(login("/api/v1/admin/auth/login", email, initial))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getCookie("JOBIS_SESSION");
    mockMvc.perform(changePassword(staff, initial, ADMIN_CHANGED)).andExpect(status().isNoContent());
    return staff;
  }

  private MockHttpServletRequestBuilder changeLevel(Cookie admin, Long memberId, String level)
      throws Exception {
    return withCsrf(put("/api/v1/admin/accounts/" + memberId + "/level"))
        .cookie(admin)
        .contentType(MediaType.APPLICATION_JSON)
        .content("{\"level\": \"%s\"}".formatted(level));
  }

  private MockHttpServletRequestBuilder updateMe(Cookie admin, String fields) throws Exception {
    return withCsrf(put("/api/v1/admin/me"))
        .cookie(admin)
        .contentType(MediaType.APPLICATION_JSON)
        .content("{" + fields + "}");
  }

  private MockHttpServletRequestBuilder updateProfile(
      Cookie admin, Long memberId, String realName, String department, String workPhone)
      throws Exception {
    return withCsrf(put("/api/v1/admin/accounts/" + memberId + "/profile"))
        .cookie(admin)
        .contentType(MediaType.APPLICATION_JSON)
        .content(
            "{\"realName\": \"%s\", \"department\": \"%s\", \"workPhone\": \"%s\"}"
                .formatted(realName, department, workPhone));
  }

  private MockHttpServletRequestBuilder revoke(Cookie admin, Long memberId, String reason)
      throws Exception {
    return postWithCsrf("/api/v1/admin/accounts/" + memberId + "/revoke")
        .cookie(admin)
        .contentType(MediaType.APPLICATION_JSON)
        .content("{\"reason\": \"%s\"}".formatted(reason));
  }

  private MockHttpServletRequestBuilder unsuspend(Cookie admin, Long memberId) throws Exception {
    return postWithCsrf("/api/v1/admin/accounts/" + memberId + "/unsuspend").cookie(admin);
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
    return withCsrf(post(path));
  }

  private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request)
      throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return request.cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }
}
