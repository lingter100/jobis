package com.jobis.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberCredential;
import com.jobis.api.auth.domain.MemberOAuthIdentity;
import com.jobis.api.auth.domain.OAuthProvider;
import com.jobis.api.auth.email.PasswordResetSender;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberPasswordResetRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.auth.service.PasswordResetService;
import com.jobis.api.auth.service.SessionTokenService;
import jakarta.servlet.http.Cookie;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(
    properties = {
      "jobis.auth.password-reset.enabled=true",
      "jobis.auth.password-reset.email-limit=2",
      "jobis.auth.password-reset.ip-limit=4"
    })
@AutoConfigureMockMvc
@Import(PasswordResetIntegrationTest.PasswordResetTestConfig.class)
class PasswordResetIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired MemberRepository memberRepository;
  @Autowired MemberCredentialRepository credentialRepository;
  @Autowired MemberOAuthIdentityRepository oauthIdentityRepository;
  @Autowired MemberPasswordResetRepository resetRepository;
  @Autowired MemberSessionRepository sessionRepository;
  @Autowired PasswordResetService resetService;
  @Autowired SessionTokenService tokenService;
  @Autowired JdbcTemplate jdbc;
  @Autowired TestPasswordResetSender sender;
  @Autowired PasswordEncoder passwordEncoder;

  @BeforeEach
  void cleanDatabase() {
    resetRepository.deleteAll();
    sessionRepository.deleteAll();
    oauthIdentityRepository.deleteAll();
    credentialRepository.deleteAll();
    memberRepository.deleteAll();
    sender.clear();
  }

  @AfterEach
  void cleanPasswordResetTokens() {
    resetRepository.deleteAll();
  }

  @Test
  void requestAlwaysAcceptsUnknownGoogleOnlyAndLocalAccountsButMailsOnlyLocalAccount()
      throws Exception {
    signupLocal("reset-local@example.com", "재설정로컬");
    createGoogleOnly("reset-google@example.com", "재설정구글");

    String unknown = requestReset("reset-unknown@example.com", "192.0.2.1", 202);
    String google = requestReset("reset-google@example.com", "192.0.2.2", 202);
    String local = requestReset("RESET-LOCAL@example.com", "192.0.2.3", 202);

    assertThat(unknown).isEqualTo(google).isEqualTo(local);
    assertThat(sender.deliveries).hasSize(1);
    assertThat(sender.deliveries.getFirst().email()).isEqualTo("reset-local@example.com");
    assertThat(resetRepository.findAll()).hasSize(1);
    assertThat(resetRepository.findAll().getFirst().getTokenHash())
        .isEqualTo(tokenService.hash(sender.deliveries.getFirst().token()))
        .doesNotContain(sender.deliveries.getFirst().token());
  }

  @Test
  void newRequestInvalidatesPreviousTokenAndSuccessfulResetRevokesEverySession()
      throws Exception {
    Cookie first = signupLocal("reset-sessions@example.com", "재설정세션");
    Cookie second = loginLocal("reset-sessions@example.com", "safe-password1!");
    requestReset("reset-sessions@example.com", "192.0.2.10", 202);
    String oldToken = sender.latest().token();
    requestReset("reset-sessions@example.com", "192.0.2.11", 202);
    String newToken = sender.latest().token();

    completeReset(oldToken, "new-password2@")
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("PASSWORD_RESET_TOKEN_ALREADY_USED"));
    completeReset(newToken, "new-password2@").andExpect(status().isNoContent());

    mockMvc.perform(get("/api/v1/auth/me").cookie(first)).andExpect(status().isUnauthorized());
    mockMvc.perform(get("/api/v1/auth/me").cookie(second)).andExpect(status().isUnauthorized());
    loginExpecting("reset-sessions@example.com", "safe-password1!", 401);
    loginExpecting("reset-sessions@example.com", "new-password2@", 200);
    assertThat(resetRepository.findAll())
        .allMatch(reset -> reset.getConsumedAt() != null);
  }

  @Test
  void passwordChangeInvalidatesOldResetLinkAndAllowsNewlyRequestedLink() throws Exception {
    String email = "reset-after-change@example.com";
    Cookie session = signupLocal(email, "변경뒤재설정");
    requestReset(email, "192.0.2.71", 202);
    String oldToken = sender.latest().token();

    mockMvc
        .perform(
            postWithCsrf("/api/v1/account/password")
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"currentPassword":"safe-password1!","newPassword":"changed-password2@"}
                    """))
        .andExpect(status().isNoContent());

    completeReset(oldToken, "stolen-link-password3#")
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("PASSWORD_RESET_TOKEN_ALREADY_USED"));
    loginExpecting(email, "changed-password2@", 200);
    requestReset(email, "192.0.2.72", 202);
    completeReset(sender.latest().token(), "fresh-link-password4$")
        .andExpect(status().isNoContent());
    loginExpecting(email, "fresh-link-password4$", 200);
  }

  @Test
  void adminPasswordChangeInvalidatesOldResetLinkAndKeepsCurrentSession() throws Exception {
    String email = "reset-admin-change@example.com";
    Instant now = Instant.now();
    Member admin = memberRepository.save(Member.issueAdmin(email, "관리자변경", now));
    credentialRepository.save(
        new MemberCredential(admin, passwordEncoder.encode("safe-password1!"), now));
    MvcResult login =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/admin/auth/login")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {"email":"%s","password":"safe-password1!"}
                        """.formatted(email)))
            .andExpect(status().isOk())
            .andReturn();
    Cookie session = login.getResponse().getCookie("JOBIS_SESSION");
    requestReset(email, "192.0.2.73", 202);
    String oldToken = sender.latest().token();

    mockMvc
        .perform(
            postWithCsrf("/api/v1/admin/auth/password")
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"currentPassword":"safe-password1!","newPassword":"changed-password2@"}
                    """))
        .andExpect(status().isNoContent());

    completeReset(oldToken, "stolen-link-password3#")
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("PASSWORD_RESET_TOKEN_ALREADY_USED"));
    mockMvc.perform(get("/api/v1/auth/me").cookie(session)).andExpect(status().isOk());
    assertThat(
            passwordEncoder.matches(
                "changed-password2@",
                credentialRepository.findById(admin.getId()).orElseThrow().getPasswordHash()))
        .isTrue();
  }

  @Test
  void rejectedPasswordChangeDoesNotInvalidateResetLink() throws Exception {
    String email = "reset-failed-change@example.com";
    Cookie session = signupLocal(email, "변경실패재설정");
    requestReset(email, "192.0.2.74", 202);
    String token = sender.latest().token();

    mockMvc
        .perform(
            postWithCsrf("/api/v1/account/password")
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"currentPassword":"wrong-password1!","newPassword":"changed-password2@"}
                    """))
        .andExpect(status().isUnauthorized());

    completeReset(token, "fresh-link-password4$").andExpect(status().isNoContent());
    loginExpecting(email, "fresh-link-password4$", 200);
  }

  @Test
  void resetRejectsWeakExpiredInvalidAndAlreadyUsedTokensWithStableCodes() throws Exception {
    signupLocal("reset-errors@example.com", "재설정오류");
    requestReset("reset-errors@example.com", "192.0.2.20", 202);
    String token = sender.latest().token();

    completeReset(token, "weakpassword")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("WEAK_PASSWORD"));
    completeReset("not-a-real-token", "new-password2@")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_PASSWORD_RESET_TOKEN"));

    jdbc.update(
        "UPDATE member_password_reset SET expires_at=? WHERE token_hash=?",
        Timestamp.from(Instant.now().minusSeconds(1)),
        tokenService.hash(token));
    completeReset(token, "new-password2@")
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.code").value("PASSWORD_RESET_TOKEN_EXPIRED"));
  }

  @Test
  void tokenCanBeConsumedOnlyOnceUnderConcurrentCompletion() throws Exception {
    signupLocal("reset-atomic@example.com", "재설정원자성");
    requestReset("reset-atomic@example.com", "192.0.2.30", 202);
    String token = sender.latest().token();
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch start = new CountDownLatch(1);

    try (var executor = Executors.newFixedThreadPool(2)) {
      var results = new ArrayList<java.util.concurrent.Future<String>>();
      for (String password : List.of("atomic-password2@", "atomic-password3#")) {
        results.add(
            executor.submit(
                () -> {
                  ready.countDown();
                  start.await();
                  try {
                    resetService.complete(token, password);
                    return "SUCCESS";
                  } catch (AuthException exception) {
                    return exception.getCode();
                  }
                }));
      }
      ready.await();
      start.countDown();
      List<String> outcomes = new ArrayList<>();
      for (var result : results) outcomes.add(result.get());
      assertThat(outcomes)
          .containsExactlyInAnyOrder("SUCCESS", "PASSWORD_RESET_TOKEN_ALREADY_USED");
    }
  }

  @Test
  void requestLimitAppliesIndependentlyToEmailAndIp() throws Exception {
    requestReset("reset-rate-email@example.com", "192.0.2.41", 202);
    requestReset("reset-rate-email@example.com", "192.0.2.42", 202);
    requestReset("reset-rate-email@example.com", "192.0.2.43", 429);

    for (int index = 0; index < 4; index += 1) {
      requestReset("reset-rate-ip-" + index + "@example.com", "192.0.2.50", 202);
    }
    requestReset("reset-rate-ip-last@example.com", "192.0.2.50", 429);
  }

  @Test
  void withdrawalDeletesPasswordResetTokens() throws Exception {
    Cookie session = signupLocal("reset-withdraw@example.com", "재설정탈퇴");
    requestReset("reset-withdraw@example.com", "192.0.2.60", 202);
    assertThat(resetRepository.count()).isOne();

    mockMvc
        .perform(
            postWithCsrf("/api/v1/account/withdrawal")
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"password":"safe-password1!","confirmation":"회원 탈퇴"}
                    """))
        .andExpect(status().isNoContent());

    assertThat(resetRepository.count()).isZero();
  }

  private String requestReset(String email, String remoteAddress, int expectedStatus)
      throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/auth/password-reset/request")
                    .with(
                        request -> {
                          request.setRemoteAddr(remoteAddress);
                          return request;
                        })
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\":\"%s\"}".formatted(email)))
            .andExpect(status().is(expectedStatus))
            .andReturn();
    return result.getResponse().getContentAsString();
  }

  private org.springframework.test.web.servlet.ResultActions completeReset(
      String token, String password) throws Exception {
    return mockMvc.perform(
        postWithCsrf("/api/v1/auth/password-reset/confirm")
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                """
                {"token":"%s","newPassword":"%s"}
                """
                    .formatted(token, password)));
  }

  private Cookie signupLocal(String email, String nickname) throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/auth/signup")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {
                          "email":"%s",
                          "password":"safe-password1!",
                          "nickname":"%s",
                          "termsAgreed":true,
                          "privacyAgreed":true
                        }
                        """
                            .formatted(email, nickname)))
            .andExpect(status().isOk())
            .andReturn();
    return result.getResponse().getCookie("JOBIS_SESSION");
  }

  private Cookie loginLocal(String email, String password) throws Exception {
    return loginExpecting(email, password, 200).getResponse().getCookie("JOBIS_SESSION");
  }

  private MvcResult loginExpecting(String email, String password, int expectedStatus)
      throws Exception {
    return mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email":"%s","password":"%s"}
                    """
                        .formatted(email, password)))
        .andExpect(status().is(expectedStatus))
        .andReturn();
  }

  private void createGoogleOnly(String email, String nickname) {
    Instant now = Instant.now();
    Member member = memberRepository.save(new Member(email, nickname, now));
    oauthIdentityRepository.save(
        new MemberOAuthIdentity(member, OAuthProvider.GOOGLE, "subject-" + nickname, email, now));
  }

  private MockHttpServletRequestBuilder postWithCsrf(String path) throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return post(path).cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }

  @TestConfiguration(proxyBeanMethods = false)
  static class PasswordResetTestConfig {

    @Bean
    @Primary
    TestPasswordResetSender testPasswordResetSender() {
      return new TestPasswordResetSender();
    }
  }

  static class TestPasswordResetSender implements PasswordResetSender {
    private final List<Delivery> deliveries = new ArrayList<>();

    @Override
    public synchronized void send(String email, String rawToken) {
      deliveries.add(new Delivery(email, rawToken));
    }

    synchronized Delivery latest() {
      return deliveries.getLast();
    }

    synchronized void clear() {
      deliveries.clear();
    }
  }

  record Delivery(String email, String token) {}
}
