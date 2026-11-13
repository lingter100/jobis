package com.jobis.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import com.jobis.api.auth.service.LoginRateLimiter;
import jakarta.servlet.http.Cookie;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest
@AutoConfigureMockMvc
class AuthIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired MemberRepository memberRepository;
  @Autowired MemberCredentialRepository credentialRepository;
  @Autowired MemberOAuthIdentityRepository oauthIdentityRepository;
  @Autowired MemberSessionRepository sessionRepository;
  @Autowired LoginRateLimiter loginRateLimiter;
  @Autowired AuthProperties authProperties;

  @BeforeEach
  void cleanDatabase() {
    sessionRepository.deleteAll();
    oauthIdentityRepository.deleteAll();
    credentialRepository.deleteAll();
    memberRepository.deleteAll();
  }

  @Test
  void signupHashesPasswordAndCreatesUsableSession() throws Exception {
    MvcResult signup =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/auth/signup")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {
                          "email": "USER@Example.com",
                          "password": "safe-password1!",
                          "nickname": "첫사용자",
                          "termsAgreed": true,
                          "privacyAgreed": true
                        }
                        """))
            .andExpect(status().isOk())
            .andExpect(cookie().httpOnly("JOBIS_SESSION", true))
            .andExpect(jsonPath("$.email").value("user@example.com"))
            .andExpect(jsonPath("$.role").value("USER"))
            .andReturn();

    var member = memberRepository.findByEmailIgnoreCase("user@example.com").orElseThrow();
    var credential = credentialRepository.findById(member.getId()).orElseThrow();
    assertThat(credential.getPasswordHash()).startsWith("$2");
    assertThat(credential.getPasswordHash()).doesNotContain("safe-password1!");

    Cookie sessionCookie = signup.getResponse().getCookie("JOBIS_SESSION");
    mockMvc
        .perform(get("/api/v1/auth/me").cookie(sessionCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.nickname").value("첫사용자"));
  }

  @Test
  void duplicateEmailIsRejected() throws Exception {
    signup("duplicate@example.com", "사용자일");

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/signup")
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson("duplicate@example.com", "사용자이")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("EMAIL_ALREADY_EXISTS"));
  }

  @Test
  void loginRejectsWrongPasswordAndAcceptsCorrectPassword() throws Exception {
    signup("login@example.com", "로그인사용자");

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email":"login@example.com","password":"wrong-password1!"}
                    """))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email":"login@example.com","password":"safe-password1!"}
                    """))
        .andExpect(status().isOk())
        .andExpect(cookie().exists("JOBIS_SESSION"));
  }

  @Test
  void logoutRevokesCurrentSession() throws Exception {
    Cookie sessionCookie = signup("logout@example.com", "로그아웃사용자");

    mockMvc
        .perform(postWithCsrf("/api/v1/auth/logout").cookie(sessionCookie))
        .andExpect(status().isNoContent())
        .andExpect(cookie().maxAge("JOBIS_SESSION", 0));

    mockMvc
        .perform(get("/api/v1/auth/me").cookie(sessionCookie))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void repeatedLoginFailuresTemporarilyLockAccount() throws Exception {
    signup("locked@example.com", "잠금사용자");

    for (int attempt = 0; attempt < 5; attempt += 1) {
      mockMvc
          .perform(
              postWithCsrf("/api/v1/auth/login")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(
                      """
                      {"email":"locked@example.com","password":"wrong-password1!"}
                      """))
          .andExpect(status().isUnauthorized());
    }

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email":"locked@example.com","password":"safe-password1!"}
                    """))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));
    assertThat(credentialRepository.findAll().getFirst().getLockedUntil()).isNotNull();
  }

  /** 잠긴 계정과 없는 이메일의 응답이 같아야 가입 여부가 드러나지 않는다 (ADR-0164). */
  @Test
  void lockedAccountAndUnknownEmailGetTheSameResponse() throws Exception {
    signup("same-response@example.com", "같은응답");
    for (int attempt = 0; attempt < 5; attempt += 1) {
      login("same-response@example.com", "wrong-password1!", "203.0.113.21")
          .andExpect(status().isUnauthorized());
    }

    MvcResult locked =
        login("same-response@example.com", "safe-password1!", "203.0.113.21").andReturn();
    MvcResult unknown =
        login("nobody@example.com", "safe-password1!", "203.0.113.21").andReturn();

    assertThat(locked.getResponse().getStatus()).isEqualTo(401);
    assertThat(locked.getResponse().getStatus()).isEqualTo(unknown.getResponse().getStatus());
    String lockedBody = locked.getResponse().getContentAsString();
    String unknownBody = unknown.getResponse().getContentAsString();
    String lockedCode = JsonPath.read(lockedBody, "$.code");
    String unknownCode = JsonPath.read(unknownBody, "$.code");
    String lockedMessage = JsonPath.read(lockedBody, "$.message");
    String unknownMessage = JsonPath.read(unknownBody, "$.message");
    assertThat(lockedCode).isEqualTo("INVALID_CREDENTIALS").isEqualTo(unknownCode);
    assertThat(lockedMessage).contains("15분").isEqualTo(unknownMessage);
  }

  /** 한 접속 주소의 실패가 한도에 닿으면 그 주소만 막고, 맞는 비밀번호도 받지 않는다 (ADR-0164). */
  @Test
  void repeatedFailuresFromOneAddressBlockLoginFromThatAddress() throws Exception {
    signup("ip-limit@example.com", "주소제한");
    String blocked = "203.0.113.22";
    // 한도 직전까지는 비밀번호 검사 없이 실패만 채운다. 마지막 한 번은 실제 로그인 실패로 채운다.
    for (int index = 0; index < authProperties.loginIpMaxFailures() - 1; index += 1) {
      loginRateLimiter.recordFailure(blocked);
    }
    login("nobody@example.com", "wrong-password1!", blocked).andExpect(status().isUnauthorized());

    login("ip-limit@example.com", "safe-password1!", blocked)
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("LOGIN_RATE_LIMITED"));
    mockMvc
        .perform(
            postWithCsrf("/api/v1/admin/auth/login")
                .with(
                    request -> {
                      request.setRemoteAddr(blocked);
                      return request;
                    })
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"email":"ip-limit@example.com","password":"safe-password1!"}
                    """))
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("LOGIN_RATE_LIMITED"));

    login("ip-limit@example.com", "safe-password1!", "203.0.113.23")
        .andExpect(status().isOk())
        .andExpect(cookie().exists("JOBIS_SESSION"));
  }

  /** 성공한 로그인은 접속 주소의 실패로 세지 않는다. */
  @Test
  void successfulLoginsDoNotCountTowardTheAddressLimit() throws Exception {
    signup("ip-success@example.com", "주소성공");
    String address = "203.0.113.24";
    for (int index = 0; index < authProperties.loginIpMaxFailures() - 1; index += 1) {
      loginRateLimiter.recordFailure(address);
    }

    login("ip-success@example.com", "safe-password1!", address).andExpect(status().isOk());
    login("ip-success@example.com", "safe-password1!", address).andExpect(status().isOk());
  }

  @Test
  void csrfIsRequiredForSignup() throws Exception {
    mockMvc
        .perform(
            post("/api/v1/auth/signup")
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson("csrf@example.com", "보호사용자")))
        .andExpect(status().isForbidden());
  }

  @Test
  void issuedCsrfTokenProtectsBrowserMutation() throws Exception {
    MvcResult csrfResult =
        mockMvc
            .perform(get("/api/v1/auth/csrf"))
            .andExpect(status().isOk())
            .andExpect(cookie().exists("XSRF-TOKEN"))
            .andExpect(cookie().httpOnly("XSRF-TOKEN", true))
            .andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");

    mockMvc
        .perform(
            post("/api/v1/auth/signup")
                .cookie(csrfCookie)
                .header("X-XSRF-TOKEN", token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson("browser-csrf@example.com", "브라우저사용자")))
        .andExpect(status().isOk())
        .andExpect(cookie().exists("JOBIS_SESSION"));
  }

  @Test
  void configuredWebOriginCanSendCredentialedRequests() throws Exception {
    mockMvc
        .perform(
            options("/api/v1/auth/login")
                .header(HttpHeaders.ORIGIN, "http://localhost:3000")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "content-type,x-xsrf-token"))
        .andExpect(status().isOk())
        .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, "http://localhost:3000"))
        .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_CREDENTIALS, "true"));
  }

  /** 가입 전 이메일 인증이 필수가 아니면(테스트 기본값) 메일을 보내지 않고 바로 가입 정보를 받게 알린다. */
  @Test
  void signupEmailVerificationRequestSkipsMailWhenVerificationIsNotRequired() throws Exception {
    signup("skip-member@example.com", "인증생략회원");

    for (String email : List.of("skip-member@example.com", "skip-new@example.com")) {
      mockMvc
          .perform(
              postWithCsrf("/api/v1/auth/signup/email-verification/request")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content("{\"email\":\"%s\"}".formatted(email)))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.verificationRequired").value(false))
          .andExpect(jsonPath("$.expiresAt").doesNotExist());
    }
  }

  /** 재설정 메일을 보낼 수 없는 설정(테스트 기본값)이면 계정이 있든 없든 같은 503으로 거절한다. */
  @Test
  void passwordResetRequestIsRejectedTheSameWayWhenMailIsNotConfigured() throws Exception {
    signup("reset-off@example.com", "재설정꺼짐");

    for (String email : List.of("reset-off@example.com", "reset-nobody@example.com")) {
      mockMvc
          .perform(
              postWithCsrf("/api/v1/auth/password-reset/request")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content("{\"email\":\"%s\"}".formatted(email)))
          .andExpect(status().isServiceUnavailable())
          .andExpect(jsonPath("$.code").value("EMAIL_DELIVERY_UNAVAILABLE"));
    }
  }

  private ResultActions login(String email, String password, String remoteAddress)
      throws Exception {
    return mockMvc.perform(
        postWithCsrf("/api/v1/auth/login")
            .with(
                request -> {
                  request.setRemoteAddr(remoteAddress);
                  return request;
                })
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                """
                {"email":"%s","password":"%s"}
                """
                    .formatted(email, password)));
  }

  private Cookie signup(String email, String nickname) throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/auth/signup")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(signupJson(email, nickname)))
            .andExpect(status().isOk())
            .andReturn();
    return result.getResponse().getCookie("JOBIS_SESSION");
  }

  private String signupJson(String email, String nickname) {
    return """
        {
          "email": "%s",
          "password": "safe-password1!",
          "nickname": "%s",
          "termsAgreed": true,
          "privacyAgreed": true
        }
        """
        .formatted(email, nickname);
  }

  private MockHttpServletRequestBuilder postWithCsrf(String path) throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return post(path).cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }
}
