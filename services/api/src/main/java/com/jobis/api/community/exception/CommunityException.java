package com.jobis.api.community.exception;

import java.util.Map;
import org.springframework.http.HttpStatus;

public class CommunityException extends RuntimeException {

  private final HttpStatus status;
  private final String code;
  private final Map<String, String> details;

  public CommunityException(HttpStatus status, String code, String message) {
    this(status, code, message, Map.of());
  }

  public CommunityException(
      HttpStatus status, String code, String message, Map<String, String> details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** 필드 하나의 입력값 오류. 응답 형식은 Bean Validation 오류(INVALID_REQUEST)와 같다. */
  public static CommunityException invalidField(String field, String message) {
    return new CommunityException(
        HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "입력값을 확인해 주세요.", Map.of(field, message));
  }

  public static CommunityException postNotFound() {
    return new CommunityException(HttpStatus.NOT_FOUND, "POST_NOT_FOUND", "글을 찾을 수 없습니다.");
  }

  public static CommunityException notPostAuthor() {
    return new CommunityException(
        HttpStatus.FORBIDDEN, "NOT_POST_AUTHOR", "본인이 쓴 글만 삭제할 수 있습니다.");
  }

  public static CommunityException topicNotFound() {
    return new CommunityException(HttpStatus.NOT_FOUND, "TOPIC_NOT_FOUND", "주제를 찾을 수 없습니다.");
  }

  public static CommunityException memberNotFound() {
    return new CommunityException(HttpStatus.NOT_FOUND, "MEMBER_NOT_FOUND", "사용자를 찾을 수 없습니다.");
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
