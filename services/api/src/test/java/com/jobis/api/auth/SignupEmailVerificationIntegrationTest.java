package com.jobis.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.domain.SignupEmailVerification;
import com.jobis.api.auth.email.EmailVerificationSender;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.auth.repository.SignupEmailVerificationRepository;
import com.jobis.api.auth.service.SessionTokenService;
import jakarta.servlet.http.Cookie;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(
    properties = {
      "jobis.auth.email-verification.enabled=true",
      "jobis.auth.email-verification.signup-required=true",
      "jobis.auth.email-verification.signup-ip-hourly-limit=3"
    })
@AutoConfigureMockMvc
@Import(SignupEmailVerificationIntegrationTest.EmailSenderTestConfig.class)
class SignupEmailVerificationIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired MemberRepository memberRepository;
  @Autowired MemberCredentialRepository credentialRepository;
  @Autowired MemberOAuthIdentityRepository oauthIdentityRepository;
  @Autowired MemberSessionRepository sessionRepository;
  @Autowired SignupEmailVerificationRepository verificationRepository;
  @Autowired SessionTokenService tokenService;
  @Autowired TestEmailSender emailSender;

  @BeforeEach
  void cleanDatabase() {
    verificationRepository.deleteAll();
    sessionRepository.deleteAll();
    oauthIdentityRepository.deleteAll();
    credentialRepository.deleteAll();
    memberRepository.deleteAll();
    emailSender.clear();
  }

  @Test
  void localSignupRequiresEmailVerificationToken() throws Exception {
    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup")
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson("required@example.com", "인증필수", null)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("EMAIL_VERIFICATION_REQUIRED"));

    assertThat(memberRepository.count()).isZero();
  }

  @Test
  void verifiedEmailCreatesVerifiedMemberAndUsableSession() throws Exception {
    requestVerification("USER@Example.com", "192.0.2.10", 202);
    assertThat(emailSender.email).isEqualTo("user@example.com");

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup/email-verification/confirm")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"%s\"}".formatted(emailSender.token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.email").value("user@example.com"));

    MvcResult signup =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/auth/signup")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(signupJson("USER@Example.com", "인증회원", emailSender.token)))
            .andExpect(status().isOk())
            .andExpect(cookie().exists("JOBIS_SESSION"))
            .andReturn();

    var member = memberRepository.findByEmailIgnoreCase("user@example.com").orElseThrow();
    assertThat(member.isEmailVerified()).isTrue();
    mockMvc
        .perform(get("/api/v1/auth/me").cookie(signup.getResponse().getCookie("JOBIS_SESSION")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.email").value("user@example.com"));
  }

  @Test
  void verificationTokenRejectsEmailMismatchAndReuse() throws Exception {
    requestVerification("verified@example.com", "192.0.2.20", 202);
    String token = emailSender.token;

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup")
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson("other@example.com", "다른이메일", token)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("SIGNUP_EMAIL_VERIFICATION_EMAIL_MISMATCH"));

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup")
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson("verified@example.com", "인증회원", token)))
        .andExpect(status().isOk());

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup")
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson("unused@example.com", "재사용시도", token)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("SIGNUP_EMAIL_VERIFICATION_TOKEN_ALREADY_USED"));
  }

  @Test
  void expiredAndInvalidVerificationTokensAreRejected() throws Exception {
    String expiredToken = "expired-signup-email-token";
    Instant now = Instant.now();
    verificationRepository.saveAndFlush(
        new SignupEmailVerification(
            "expired@example.com",
            tokenService.hash(expiredToken),
            now.minus(Duration.ofMinutes(31)),
            now.minusSeconds(1)));

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup/email-verification/confirm")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"%s\"}".formatted(expiredToken)))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.code").value("SIGNUP_EMAIL_VERIFICATION_TOKEN_EXPIRED"));

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup/email-verification/confirm")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"never-issued-token\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_SIGNUP_EMAIL_VERIFICATION_TOKEN"));
  }

  @Test
  void publicVerificationRequestEnforcesCooldownAndIpLimit() throws Exception {
    requestVerification("cooldown@example.com", "192.0.2.30", 202);
    requestVerification("cooldown@example.com", "192.0.2.31", 429);

    requestVerification("ip-one@example.com", "192.0.2.40", 202);
    requestVerification("ip-two@example.com", "192.0.2.40", 202);
    requestVerification("ip-three@example.com", "192.0.2.40", 202);
    requestVerification("ip-four@example.com", "192.0.2.40", 429);
  }

  /** 인증이 필수인 설정에서는 메일을 보내고, 화면이 링크를 기다리도록 필수임을 알린다. */
  @Test
  void requestTellsTheScreenThatVerificationIsRequired() throws Exception {
    MvcResult result = requestVerificationResult("required-flag@example.com", "192.0.2.80");

    assertThat(result.getResponse().getStatus()).isEqualTo(202);
    Boolean required =
        JsonPath.read(result.getResponse().getContentAsString(), "$.verificationRequired");
    assertThat(required).isTrue();
    assertThat(emailSender.email).isEqualTo("required-flag@example.com");
  }

  /** 메일을 보내지 못한 요청은 이메일 기준 대기·횟수에 넣지 않는다. 발송 장애로 사용자가 막히지 않게 한다. */
  @Test
  void failedDeliveryDoesNotCountAgainstTheEmail() throws Exception {
    emailSender.failing = true;
    requestVerification("retry@example.com", "192.0.2.60", 503);
    requestVerification("retry@example.com", "192.0.2.61", 503);
    assertThat(verificationRepository.count()).isZero();

    emailSender.failing = false;
    requestVerification("retry@example.com", "192.0.2.62", 202);
    assertThat(emailSender.email).isEqualTo("retry@example.com");
    assertThat(verificationRepository.count()).isEqualTo(1);

    // 보낸 뒤에는 원래대로 재요청 대기가 걸린다.
    requestVerification("retry@example.com", "192.0.2.63", 429);
  }

  /** 접속 주소 기준 횟수는 실패한 요청도 세어, 발송 장애 중 반복 요청을 막는다. */
  @Test
  void failedDeliveryStillCountsAgainstTheAddress() throws Exception {
    emailSender.failing = true;
    requestVerification("down-one@example.com", "192.0.2.70", 503);
    requestVerification("down-two@example.com", "192.0.2.70", 503);
    requestVerification("down-three@example.com", "192.0.2.70", 503);
    requestVerification("down-four@example.com", "192.0.2.70", 429);
  }

  /** 가입된 이메일도 새 이메일과 같은 응답을 받고, 사정은 메일로만 알린다 (ADR-0164). */
  @Test
  void registeredEmailGetsTheSameResponseAndOnlyANoticeMail() throws Exception {
    // 인증 요청 API를 거치면 재요청 대기 시간이 아래 요청에 걸리므로, 가입에 쓸 인증 기록을 직접 넣는다.
    Instant now = Instant.now();
    verificationRepository.save(
        new SignupEmailVerification(
            "member@example.com",
            tokenService.hash("member-signup-token"),
            now,
            now.plus(Duration.ofMinutes(30))));
    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup")
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson("member@example.com", "기존회원", "member-signup-token")))
        .andExpect(status().isOk());
    verificationRepository.deleteAll();

    MvcResult fresh = requestVerificationResult("fresh@example.com", "192.0.2.51");
    String freshToken = emailSender.token;
    emailSender.clear();
    MvcResult registered = requestVerificationResult("MEMBER@example.com", "192.0.2.52");

    assertThat(registered.getResponse().getStatus()).isEqualTo(202);
    assertThat(registered.getResponse().getStatus()).isEqualTo(fresh.getResponse().getStatus());
    Map<String, Object> freshBody =
        JsonPath.read(fresh.getResponse().getContentAsString(), "$");
    Map<String, Object> registeredBody =
        JsonPath.read(registered.getResponse().getContentAsString(), "$");
    assertThat(registeredBody.keySet())
        .isEqualTo(freshBody.keySet())
        .contains("expiresAt", "resendAvailableAt");

    // 인증 링크는 보내지 않고 안내 메일만 보낸다.
    assertThat(freshToken).isNotBlank();
    assertThat(emailSender.token).isEmpty();
    assertThat(emailSender.alreadyRegisteredEmail).isEqualTo("member@example.com");
    assertThat(verificationRepository.findFirstByEmailOrderByCreatedAtDesc("member@example.com"))
        .get()
        .satisfies(verification -> assertThat(verification.getConsumedAt()).isNotNull());

    // 재요청 대기 시간도 새 이메일과 똑같이 걸린다.
    requestVerification("member@example.com", "192.0.2.53", 429);
    requestVerification("fresh@example.com", "192.0.2.54", 429);
    assertThat(memberRepository.count()).isEqualTo(1);
  }

  private MvcResult requestVerificationResult(String email, String remoteAddress)
      throws Exception {
    return mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup/email-verification/request")
                .with(
                    request -> {
                      request.setRemoteAddr(remoteAddress);
                      return request;
                    })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\"}".formatted(email)))
        .andReturn();
  }

  private void requestVerification(String email, String remoteAddress, int expectedStatus)
      throws Exception {
    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup/email-verification/request")
                .with(
                    request -> {
                      request.setRemoteAddr(remoteAddress);
                      return request;
                    })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\"}".formatted(email)))
        .andExpect(status().is(expectedStatus));
  }

  private String signupJson(String email, String nickname, String token) {
    String tokenValue = token == null ? "null" : "\"" + token + "\"";
    return """
        {
          "email":"%s",
          "password":"safe-password1!",
          "nickname":"%s",
          "termsAgreed":true,
          "privacyAgreed":true,
          "emailVerificationToken":%s
        }
        """
        .formatted(email, nickname, tokenValue);
  }

  private MockHttpServletRequestBuilder postWithCsrf(String path) throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return post(path).cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }

  @TestConfiguration(proxyBeanMethods = false)
  static class EmailSenderTestConfig {

    @Bean
    @Primary
    TestEmailSender testEmailSender() {
      return new TestEmailSender();
    }
  }

  static class TestEmailSender implements EmailVerificationSender {
    String email = "";
    String token = "";
    String alreadyRegisteredEmail = "";
    boolean failing;

    @Override
    public void send(String email, String rawToken) {
      failIfDown();
      this.email = email;
      this.token = rawToken;
    }

    @Override
    public void sendAlreadyRegistered(String email) {
      failIfDown();
      this.alreadyRegisteredEmail = email;
    }

    /** 실제 발송기가 SMTP 오류를 바꿔 던지는 것과 같은 503을 낸다. */
    private void failIfDown() {
      if (failing) {
        throw new AuthException(
            HttpStatus.SERVICE_UNAVAILABLE,
            "EMAIL_DELIVERY_UNAVAILABLE",
            "인증 메일을 보낼 수 없습니다. 잠시 후 다시 시도해 주세요.");
      }
    }

    void clear() {
      email = "";
      token = "";
      alreadyRegisteredEmail = "";
      failing = false;
    }
  }
}
