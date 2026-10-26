package com.jobis.api.experience;

import org.springframework.http.HttpStatus;

public class ExperienceException extends RuntimeException {
  private final HttpStatus status;
  private final String code;

  public ExperienceException(HttpStatus status, String code, String message) {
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
