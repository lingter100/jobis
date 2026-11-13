package com.jobis.api.notice;

import org.springframework.http.HttpStatus;

public class NoticeException extends RuntimeException {

  private final HttpStatus status;
  private final String code;

  public NoticeException(HttpStatus status, String code, String message) {
    super(message);
    this.status = status;
    this.code = code;
  }

  /** 초안·예약 공지도 사용자에게는 없는 공지와 같은 응답을 준다. */
  public static NoticeException notFound() {
    return new NoticeException(HttpStatus.NOT_FOUND, "NOTICE_NOT_FOUND", "공지사항을 찾을 수 없습니다.");
  }

  /** 게시 중인 공지는 내린 뒤에만 수정·삭제할 수 있다. */
  public static NoticeException publishedLocked() {
    return new NoticeException(
        HttpStatus.CONFLICT, "NOTICE_PUBLISHED_LOCKED", "게시 중인 게시글입니다.");
  }

  public HttpStatus getStatus() {
    return status;
  }

  public String getCode() {
    return code;
  }
}
