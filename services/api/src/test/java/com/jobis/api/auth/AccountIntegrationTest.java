package com.jobis.api.auth;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest
@AutoConfigureMockMvc
@Import(AccountIntegrationTest.GoogleVerifierTestConfig.class)
class AccountIntegrationTest {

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
  void localAccountProfileCanBeReadAndNicknameCanBeChanged() throws Exception {
    Cookie session = signupLocal("account@example.com", "변경전닉네임");

    mockMvc
        .perform(get("/api/v1/account").cookie(session))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.email").value("account@example.com"))
        .andExpect(jsonPath("$.nickname").value("변경전닉네임"))
        .andExpect(jsonPath("$.emailVerified").value(false))
        .andExpect(jsonPath("$.loginMethods[0]").value("LOCAL"))
        .andExpect(jsonPath("$.loginMethods.length()").value(1));

    mockMvc
        .perform(
            patchWithCsrf("/api/v1/account")
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\":\"  변경후닉네임  \"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.nickname").value("변경후닉네임"));

    mockMvc
        .perform(get("/api/v1/auth/me").cookie(session))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.nickname").value("변경후닉네임"));
  }

  @Test
  void nicknameUpdateRequiresCsrfAndRejectsDuplicateName() throws Exception {
    signupLocal("first@example.com", "먼저사용중");
    Cookie second = signupLocal("second@example.com", "두번째사용자");

    mockMvc
        .perform(
            patch("/api/v1/account")
                .cookie(second)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\":\"새닉네임\"}"))
        .andExpect(status().isForbidden());

    mockMvc
        .perform(
            patchWithCsrf("/api/v1/account")
                .cookie(second)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\":\"먼저사용중\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("NICKNAME_ALREADY_EXISTS"));
  }

  @Test
  void nicknameUpdateRejectsValueShorterThanTwoTrimmedCharacters() throws Exception {
    Cookie session = signupLocal("short@example.com", "기존닉네임");

    mockMvc
        .perform(
            patchWithCsrf("/api/v1/account")
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\":\" 가 \"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_NICKNAME"));
  }

  @Test
  void googleAccountShowsVerifiedEmailAndGoogleLoginMethod() throws Exception {
    MvcResult signup =
        mockMvc
            .perform(
                postWithCsrf("/api/v1/auth/google")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {
                          "credential":"account-google|google@example.com|Google User",
                          "signup":true,
                          "nickname":"구글계정",
                          "termsAgreed":true,
                          "privacyAgreed":true
                        }
                        """))
            .andExpect(status().isOk())
            .andReturn();

    mockMvc
        .perform(
            get("/api/v1/account")
                .cookie(signup.getResponse().getCookie("JOBIS_SESSION")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.emailVerified").value(true))
        .andExpect(jsonPath("$.loginMethods[0]").value("GOOGLE"))
        .andExpect(jsonPath("$.loginMethods.length()").value(1));
  }

  @Test
  void linkedGoogleWithDifferentEmailDoesNotVerifyLocalLoginEmail() throws Exception {
    Cookie session = signupLocal("local@example.com", "연결계정");

    mockMvc
        .perform(
            postWithCsrf("/api/v1/auth/google/link")
                .cookie(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "credential":"account-linked|other@example.com|Other User",
                      "password":"safe-password1!"
                    }
                    """))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/v1/account").cookie(session))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.emailVerified").value(false))
        .andExpect(jsonPath("$.loginMethods[0]").value("LOCAL"))
        .andExpect(jsonPath("$.loginMethods[1]").value("GOOGLE"))
        .andExpect(jsonPath("$.loginMethods.length()").value(2));
  }

  @Test
  void accountProfileRequiresAuthentication() throws Exception {
    mockMvc.perform(get("/api/v1/account")).andExpect(status().isUnauthorized());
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

  private MockHttpServletRequestBuilder postWithCsrf(String path) throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return post(path).cookie(csrfCookie).header("X-XSRF-TOKEN", token);
  }

  private MockHttpServletRequestBuilder patchWithCsrf(String path) throws Exception {
    MvcResult csrfResult =
        mockMvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    String token = JsonPath.read(csrfResult.getResponse().getContentAsString(), "$.token");
    Cookie csrfCookie = csrfResult.getResponse().getCookie("XSRF-TOKEN");
    return patch(path).cookie(csrfCookie).header("X-XSRF-TOKEN", token);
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
