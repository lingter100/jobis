package com.jobis.api.coverletterai;

import org.springframework.http.HttpStatus;

public class CoverLetterAiException extends RuntimeException {
  private final HttpStatus status;
  private final String code;

  CoverLetterAiException(HttpStatus status, String code, String message) {
    super(message);
    this.status = status;
    this.code = code;
  }

  HttpStatus status() {
    return status;
  }

  String code() {
    return code;
  }

  static CoverLetterAiException notConfigured() {
    return new CoverLetterAiException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "COVER_LETTER_AI_NOT_CONFIGURED",
        "AI 초안 기능에 서버 키가 아직 설정되지 않았습니다.");
  }

  static CoverLetterAiException unavailable() {
    return new CoverLetterAiException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "COVER_LETTER_AI_UNAVAILABLE",
        "AI 초안 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }

  static CoverLetterAiException rateLimited() {
    return new CoverLetterAiException(
        HttpStatus.TOO_MANY_REQUESTS,
        "COVER_LETTER_AI_RATE_LIMITED",
        "AI 요청이 많습니다. 잠시 후 다시 시도해 주세요.");
  }

  static CoverLetterAiException invalidOutput() {
    return new CoverLetterAiException(
        HttpStatus.BAD_GATEWAY,
        "COVER_LETTER_AI_INVALID_OUTPUT",
        "AI 응답을 안전하게 적용할 수 없습니다. 다시 생성해 주세요.");
  }
}
