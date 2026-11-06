package com.jobis.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** 실제 세션 쿠키로 조회하는 동안 다른 화면의 승인 토큰을 무효화하면 안 된다. */
@SpringBootTest
@AutoConfigureMockMvc
class AuthenticatedCsrfLifecycleTest {
  @Autowired MockMvc mvc;

  @Test void authenticatedReadKeepsExistingCsrfCookie() throws Exception {
    var csrf = mvc.perform(get("/api/v1/auth/csrf")).andReturn();
    Cookie token = csrf.getResponse().getCookie("XSRF-TOKEN");
    var suffix = UUID.randomUUID().toString().substring(0, 8);
    var signup = mvc.perform(post("/api/v1/auth/signup").cookie(token)
        .header("X-XSRF-TOKEN", token.getValue()).contentType(MediaType.APPLICATION_JSON)
        .content("""
          {"email":"csrf-%s@example.test","nickname":"csrf%s","password":"safe-password1!","termsAgreed":true,"privacyAgreed":true}
          """.formatted(suffix, suffix))).andExpect(status().isOk()).andReturn();
    Cookie session = signup.getResponse().getCookie("JOBIS_SESSION");
    assertThat(signup.getResponse().getCookie("XSRF-TOKEN").getMaxAge()).isZero();
    var current = mvc.perform(get("/api/v1/auth/csrf").cookie(session, token))
        .andExpect(status().isOk()).andReturn();
    String expected = JsonPath.read(current.getResponse().getContentAsString(), "$.token");
    Cookie currentToken = new Cookie("XSRF-TOKEN", expected);
    var read = mvc.perform(get("/api/v1/auth/me").cookie(session, currentToken))
        .andExpect(status().isOk()).andReturn();
    Cookie next = read.getResponse().getCookie("XSRF-TOKEN");
    assertThat(next == null || expected.equals(next.getValue())).as("조회는 기존 승인용 토큰을 변경하지 않음").isTrue();
    assertThat(read.getRequest().getSession(false)).isNull();
    assertThat(read.getResponse().getCookie("JSESSIONID")).isNull();
    mvc.perform(post("/api/v1/auth/logout").cookie(session, currentToken)).andExpect(status().isForbidden());
    mvc.perform(post("/api/v1/auth/logout").cookie(session, currentToken).header("X-XSRF-TOKEN", "wrong")).andExpect(status().isForbidden());
    var logout = mvc.perform(post("/api/v1/auth/logout").cookie(session, currentToken).header("X-XSRF-TOKEN", expected))
        .andExpect(status().isNoContent()).andReturn();
    assertThat(logout.getResponse().getCookie("JOBIS_SESSION").getMaxAge()).isZero();
    assertThat(logout.getResponse().getCookie("XSRF-TOKEN").getMaxAge()).isZero();
  }
}
