package com.jobis.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.jobis.api.auth.google.GoogleIdTokenVerifier;
import com.jobis.api.auth.google.GoogleIdentity;
import com.jobis.api.auth.repository.MemberCredentialRepository;
import com.jobis.api.auth.repository.MemberOAuthIdentityRepository;
import com.jobis.api.auth.repository.MemberRepository;
import com.jobis.api.auth.repository.MemberSessionRepository;
import jakarta.servlet.http.Cookie;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest
@AutoConfigureMockMvc
@Import(GoogleAuthIntegrationTest.GoogleVerifierTestConfig.class)
class GoogleAuthIntegrationTest {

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
  void unknownGoogleIdentityRequiresExplicitSignup() throws Exception {
    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .content(googleJson("google-a|new@example.com|새 사용자", false, null)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("GOOGLE_SIGNUP_REQUIRED"));

    assertThat(memberRepository.count()).isZero();
  }

  @Test
  void googleSignupCreatesIdentityAndSessionWithoutPasswordCredential() throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/auth/google")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(googleJson("google-b|google@example.com|구글 사용자", true, "구글회원")))
            .andExpect(status().isOk())
            .andExpect(cookie().httpOnly("JOBIS_SESSION", true))
            .andExpect(jsonPath("$.email").value("google@example.com"))
            .andReturn();

    var member = memberRepository.findByEmailIgnoreCase("google@example.com").orElseThrow();
    assertThat(credentialRepository.findById(member.getId())).isEmpty();
    assertThat(oauthIdentityRepository.findByMemberIdAndProvider(member.getId(), com.jobis.api.auth.domain.OAuthProvider.GOOGLE))
        .isPresent();

    mockMvc
        .perform(get("/api/v1/auth/me").cookie(result.getResponse().getCookie("JOBIS_SESSION")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.nickname").value("구글회원"));
  }

  @Test
  void googleSignupRequiresAgreements() throws Exception {
    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "credential": "google-c|consent@example.com|동의 사용자",
                      "signup": true,
                      "nickname": "동의회원",
                      "termsAgreed": false,
                      "privacyAgreed": true
                    }
                    """))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("REQUIRED_AGREEMENT_MISSING"));
  }

  @Test
  void sameEmailNeverAutomaticallyMergesLocalAndGoogleAccounts() throws Exception {
    signupLocal("same@example.com", "자체회원");

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .content(googleJson("google-d|same@example.com|같은 이메일", true, "구글별명")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("GOOGLE_ACCOUNT_LINK_REQUIRED"));

    assertThat(memberRepository.count()).isEqualTo(1);
    assertThat(oauthIdentityRepository.count()).isZero();
  }

  @Test
  void authenticatedMemberCanLinkGoogleAndThenLoginWithIt() throws Exception {
    Cookie localSession = signupLocal("local@example.com", "연결회원");

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/google/link")
                .cookie(localSession)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "credential":"google-e|different-google@example.com|연결 사용자",
                      "password":"safe-password1!"
                    }
                    """))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.googleConnected").value(true));

    mockMvc
        .perform(get("/api/v1/auth/connections").cookie(localSession))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.googleConnected").value(true));

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .content(googleJson("google-e|different-google@example.com|연결 사용자", false, null)))
        .andExpect(status().isOk())
        .andExpect(cookie().exists("JOBIS_SESSION"))
        .andExpect(jsonPath("$.id").value(memberRepository.findByEmailIgnoreCase("local@example.com").orElseThrow().getId()));
  }

  @Test
  void googleLinkRequiresCurrentPasswordReauthentication() throws Exception {
    Cookie localSession = signupLocal("reauth@example.com", "재인증회원");

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/google/link")
                .cookie(localSession)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "credential":"google-f|reauth@example.com|재인증 사용자",
                      "password":"wrong-password1!"
                    }
                    """))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));

    assertThat(oauthIdentityRepository.count()).isZero();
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
                          "email": "%s",
                          "password": "safe-password1!",
                          "nickname": "%s",
                          "termsAgreed": true,
                          "privacyAgreed": true
                        }
                        """
                            .formatted(email, nickname)))
            .andExpect(status().isOk())
            .andReturn();
    return result.getResponse().getCookie("JOBIS_SESSION");
  }

  private String googleJson(String credential, boolean signup, String nickname) {
    return """
        {
          "credential": "%s",
          "signup": %s,
          "nickname": %s,
          "termsAgreed": %s,
          "privacyAgreed": %s
        }
        """
        .formatted(
            credential,
            signup,
            nickname == null ? "null" : "\"" + nickname + "\"",
            signup,
            signup);
  }

  private MockHttpServletRequestBuilder postWithCsrf(String path) throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return post(path).cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }

  @TestConfiguration(proxyBeanMethods = false)
  static class GoogleVerifierTestConfig {

    @Bean
    @Primary
    GoogleIdTokenVerifier testGoogleIdTokenVerifier() {
      return credential -> {
        String[] parts = credential.split("\\|", 3);
        if (parts.length != 3) {
          throw new IllegalArgumentException("invalid test credential");
        }
        return new GoogleIdentity(parts[0], parts[1], parts[2]);
      };
    }
  }
}
