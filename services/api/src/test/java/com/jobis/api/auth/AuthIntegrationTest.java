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
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest
@AutoConfigureMockMvc
class AuthIntegrationTest {

  @Autowired MockMvc mockMvc;
  @Autowired MemberRepository memberRepository;
  @Autowired MemberCredentialRepository credentialRepository;
  @Autowired MemberOAuthIdentityRepository oauthIdentityRepository;
  @Autowired MemberSessionRepository sessionRepository;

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
        .andExpect(status().isLocked())
        .andExpect(jsonPath("$.code").value("ACCOUNT_TEMPORARILY_LOCKED"));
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
