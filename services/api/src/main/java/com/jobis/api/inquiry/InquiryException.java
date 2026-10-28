package com.jobis.api.inquiry;

import java.util.Map;
import org.springframework.http.HttpStatus;

public class InquiryException extends RuntimeException {

  private final HttpStatus status;
  private final String code;
  private final Map<String, String> details;

  public InquiryException(HttpStatus status, String code, String message) {
    this(status, code, message, Map.of());
  }

  public InquiryException(
      HttpStatus status, String code, String message, Map<String, String> details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** 남의 문의도 없는 문의와 같은 응답을 준다. */
  public static InquiryException notFound() {
    return new InquiryException(HttpStatus.NOT_FOUND, "INQUIRY_NOT_FOUND", "문의를 찾을 수 없습니다.");
  }

  public static InquiryException invalidField(String field, String message) {
    return new InquiryException(
        HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "입력값을 확인해 주세요.", Map.of(field, message));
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
