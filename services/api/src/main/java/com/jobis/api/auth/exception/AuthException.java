package com.jobis.api.auth.exception;

import org.springframework.http.HttpStatus;

public class AuthException extends RuntimeException {

  private final HttpStatus status;
  private final String code;

  /** 관리자 계정이 사용자용 계정 기능을 부를 때 (ADR-0086). */
  public static AuthException adminAccountFeatureNotAllowed() {
    return new AuthException(
        HttpStatus.FORBIDDEN,
        "ADMIN_ACCOUNT_FEATURE_NOT_ALLOWED",
        "관리자 계정은 관리자 화면의 내 계정을 이용해 주세요.");
  }

  public AuthException(HttpStatus status, String code, String message) {
    super(message);
    this.status = status;
    this.code = code;
  }

  public HttpStatus getStatus() {
    return status;
  }

  public String getCode() {
    return code;
  }
}
