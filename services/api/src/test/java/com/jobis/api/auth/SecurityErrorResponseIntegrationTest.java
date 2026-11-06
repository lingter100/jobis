package com.jobis.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** 보안 필터가 직접 쓰는 오류 응답도 UTF-8로 내보내 한글 메시지가 깨지지 않는다 (S15P31B103-318). */
@SpringBootTest
@AutoConfigureMockMvc
class SecurityErrorResponseIntegrationTest {

  @Autowired MockMvc mockMvc;

  @Test
  void unauthenticatedErrorKeepsKoreanMessage() throws Exception {
    MvcResult result =
        mockMvc
            .perform(get("/api/v1/account"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("AUTHENTICATION_REQUIRED"))
            .andExpect(jsonPath("$.message").value("로그인이 필요합니다."))
            .andReturn();

    assertThat(result.getResponse().getCharacterEncoding()).isEqualToIgnoringCase("UTF-8");
    assertThat(result.getResponse().getContentType()).containsIgnoringCase("charset=UTF-8");
  }
}
