package com.jobis.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(
    properties = {
      "jobis.auth.session-cookie-name=JOBIS_DEV_SESSION",
      "jobis.auth.csrf-cookie-name=XSRF_DEV_TOKEN",
      "jobis.auth.cookie-secure=true",
      "spring.datasource.url=jdbc:h2:mem:deployment;MODE=MySQL;DATABASE_TO_LOWER=TRUE"
    })
@AutoConfigureMockMvc
class DeploymentCookieIntegrationTest {

  @Autowired MockMvc mockMvc;

  @Test
  void environmentCookieNamesAreUsedAndOtherEnvironmentCsrfIsRejected() throws Exception {
    MvcResult response =
        mockMvc
            .perform(get("/api/v1/auth/csrf").secure(true))
            .andExpect(status().isOk())
            .andExpect(cookie().exists("XSRF_DEV_TOKEN"))
            .andExpect(cookie().secure("XSRF_DEV_TOKEN", true))
            .andExpect(cookie().httpOnly("XSRF_DEV_TOKEN", true))
            .andReturn();
    assertThat(response.getResponse().getCookie("XSRF-TOKEN")).isNull();
    String token = JsonPath.read(response.getResponse().getContentAsString(), "$.token");
    String signup =
        """
        {
          "email":"deployment@example.com", "password":"safe-password1!",
          "nickname":"배포검증", "termsAgreed":true, "privacyAgreed":true
        }
        """;

    mockMvc
        .perform(
            post("/api/v1/auth/signup")
                .secure(true)
                .cookie(new Cookie("XSRF_PROD_TOKEN", token))
                .header("X-XSRF-TOKEN", token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(signup))
        .andExpect(status().isForbidden());

    mockMvc
        .perform(
            post("/api/v1/auth/signup")
                .secure(true)
                .cookie(response.getResponse().getCookie("XSRF_DEV_TOKEN"))
                .header("X-XSRF-TOKEN", token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(signup))
        .andExpect(status().isOk())
        .andExpect(cookie().exists("JOBIS_DEV_SESSION"))
        .andExpect(cookie().secure("JOBIS_DEV_SESSION", true));
  }
}
