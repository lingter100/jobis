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

  /**
   * 이 실패가 모델(GMS)을 실제로 호출해 응답을 받은 뒤에 난 것인지 (S15P31B103-344, ADR-0149 일부 대체 ADR). 멤버십 하루 한도는
   * 모델을 부른 실패를 사용량으로 센다. 토큰을 썼는데 횟수를 되돌리면 실패를 반복해 한도 없이 팀 크레딧을 쓸 수 있기 때문이다.
   * 모델에 닿지 못했거나 결과가 불확실한 실패(설정 없음·연결 실패·시간 초과·요청 제한·요청 오류·내부 오류)는 세지 않는다.
   *
   * <p>새 오류 코드를 추가하면 여기에서도 분류를 정한다.
   */
  public boolean modelCalled() {
    return switch (code) {
      case "COVER_LETTER_AI_INVALID_OUTPUT",
          "COVER_LETTER_AI_LENGTH_TARGET_NOT_MET",
          "COVER_LETTER_AI_JOB_CONTEXT_NOT_MET",
          "COVER_LETTER_AI_OUTPUT_TRUNCATED",
          "COVER_LETTER_AI_SCHEMA_MISMATCH",
          "COVER_LETTER_AI_CONTENT_FILTERED" ->
          true;
      default -> false;
    };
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

  static CoverLetterAiException lengthTargetNotMet() {
    return new CoverLetterAiException(
        HttpStatus.BAD_GATEWAY,
        "COVER_LETTER_AI_LENGTH_TARGET_NOT_MET",
        "AI 답변이 목표 분량에 미치지 못했습니다. 다시 생성해 주세요.");
  }

  static CoverLetterAiException jobContextNotMet() {
    return new CoverLetterAiException(
        HttpStatus.BAD_GATEWAY,
        "COVER_LETTER_AI_JOB_CONTEXT_NOT_MET",
        "AI 답변이 실제 공고와 저장 경험을 충분히 연결하지 못했습니다. 다시 생성해 주세요.");
  }

  static CoverLetterAiException postingNotFound() {
    return new CoverLetterAiException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        "COVER_LETTER_AI_POSTING_NOT_FOUND",
        "선택한 채용 공고를 확인할 수 없습니다.");
  }

  static CoverLetterAiException positionNotFound() {
    return new CoverLetterAiException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        "COVER_LETTER_AI_POSITION_NOT_FOUND",
        "선택한 공고에서 해당 직무를 확인할 수 없습니다.");
  }

  static CoverLetterAiException postingUnavailable() {
    return new CoverLetterAiException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "COVER_LETTER_AI_POSTING_UNAVAILABLE",
        "채용 공고 내용을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }

  static CoverLetterAiException outputTruncated() {
    return new CoverLetterAiException(
        HttpStatus.BAD_GATEWAY,
        "COVER_LETTER_AI_OUTPUT_TRUNCATED",
        "AI 응답이 길이 제한으로 중단되었습니다. 다시 생성해 주세요.");
  }

  static CoverLetterAiException schemaMismatch() {
    return new CoverLetterAiException(
        HttpStatus.BAD_GATEWAY,
        "COVER_LETTER_AI_SCHEMA_MISMATCH",
        "AI 응답 형식이 올바르지 않습니다. 다시 생성해 주세요.");
  }

  static CoverLetterAiException contentFiltered() {
    return new CoverLetterAiException(
        HttpStatus.BAD_GATEWAY,
        "COVER_LETTER_AI_CONTENT_FILTERED",
        "AI 안전 정책으로 생성이 중단되었습니다. 문항과 경험 내용을 확인해 주세요.");
  }

  static CoverLetterAiException providerRejected() {
    return new CoverLetterAiException(
        HttpStatus.BAD_GATEWAY,
        "COVER_LETTER_AI_PROVIDER_REJECTED",
        "AI 제공자가 요청을 처리하지 못했습니다. 오류 ID와 함께 관리자에게 문의해 주세요.");
  }

  static CoverLetterAiException invalidRequest() {
    return new CoverLetterAiException(
        HttpStatus.BAD_GATEWAY,
        "COVER_LETTER_AI_INVALID_REQUEST",
        "AI 요청 데이터 검증에 실패했습니다. 오류 ID와 함께 관리자에게 문의해 주세요.");
  }

  static CoverLetterAiException internalError() {
    return new CoverLetterAiException(
        HttpStatus.BAD_GATEWAY,
        "COVER_LETTER_AI_INTERNAL_ERROR",
        "AI 응답 처리 중 내부 오류가 발생했습니다. 오류 ID와 함께 관리자에게 문의해 주세요.");
  }
}
