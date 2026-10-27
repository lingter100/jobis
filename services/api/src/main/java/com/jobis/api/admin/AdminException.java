package com.jobis.api.admin;

import org.springframework.http.HttpStatus;

/** 관리자 기능의 업무 규칙 위반. 코드는 화면이 안내 문구를 고르는 데 쓴다. */
public class AdminException extends RuntimeException {

  private final HttpStatus status;
  private final String code;

  public AdminException(HttpStatus status, String code, String message) {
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
