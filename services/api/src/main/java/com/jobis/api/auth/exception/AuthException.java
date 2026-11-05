package com.jobis.api.auth.exception;

import java.util.Map;
import org.springframework.http.HttpStatus;

public class AuthException extends RuntimeException {

  private final HttpStatus status;
  private final String code;
  private final Map<String, String> details;

  /** 관리자 계정이 사용자용 계정 기능을 부를 때 (ADR-0090). */
  public static AuthException adminAccountFeatureNotAllowed() {
    return new AuthException(
        HttpStatus.FORBIDDEN,
        "ADMIN_ACCOUNT_FEATURE_NOT_ALLOWED",
        "관리자 계정은 관리자 화면의 내 계정을 이용해 주세요.");
  }

  public AuthException(HttpStatus status, String code, String message) {
    this(status, code, message, Map.of());
  }

  /** @param details 화면이 메시지 대신 쓸 수 있는 구조화한 값. 예: 정지 사유·종료 시각 */
  public AuthException(
      HttpStatus status, String code, String message, Map<String, String> details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = Map.copyOf(details);
  }

  public HttpStatus getStatus() {
    return status;
  }

  public String getCode() {
    return code;
  }

  public Map<String, String> getDetails() {
    return details;
  }
}
