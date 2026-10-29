package com.jobis.api.faq;

import org.springframework.http.HttpStatus;

public class FaqException extends RuntimeException {

  private final HttpStatus status;
  private final String code;

  public FaqException(HttpStatus status, String code, String message) {
    super(message);
    this.status = status;
    this.code = code;
  }

  public static FaqException notFound() {
    return new FaqException(HttpStatus.NOT_FOUND, "FAQ_NOT_FOUND", "FAQ를 찾을 수 없습니다.");
  }

  public HttpStatus getStatus() {
    return status;
  }

  public String getCode() {
    return code;
  }
}
