package com.jobis.api.auth.web;

public record PasswordResetRequestResponse(String message) {

  public static PasswordResetRequestResponse accepted() {
    return new PasswordResetRequestResponse(
        "입력한 이메일로 로그인 가능한 계정이 있으면 비밀번호 재설정 메일을 보냈습니다.");
  }
}
