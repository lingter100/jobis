package com.jobis.api.common.api;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

class GlobalExceptionHandlerTest {
  private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

  private ApiError conflict(String path) {
    var response = handler.handleConflict(new MockHttpServletRequest("POST", path));
    assertThat(response.getStatusCode().value()).isEqualTo(409);
    return response.getBody();
  }

  @Test
  void accountPathsKeepAccountConflict() {
    for (String path :
        new String[] {
          "/api/v1/auth/signup",
          "/api/v1/auth/google",
          "/api/v1/account",
          "/api/v1/admin/accounts",
          "/api/v1/admin/me/profile"
        }) {
      assertThat(conflict(path).code()).as(path).isEqualTo("ACCOUNT_CONFLICT");
      assertThat(conflict(path).message()).isEqualTo("이미 사용 중인 이메일 또는 닉네임입니다.");
    }
  }

  @Test
  void otherPathsDoNotMentionAccount() {
    for (String path :
        new String[] {
          "/api/v1/pc-question-devices/approve",
          "/api/v1/automation-input/jobs",
          "/api/v1/accounting",
          "/api/v1/admin/members/1/sanctions"
        }) {
      assertThat(conflict(path).code()).as(path).isEqualTo("DATA_CONFLICT");
      assertThat(conflict(path).message()).doesNotContain("이메일", "닉네임");
    }
  }
}
