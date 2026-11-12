package com.jobis.api.coverletterai;

/**
 * 다른 패키지의 테스트(멤버십 하루 한도 등)가 자소서 AI 실패를 흉내 낼 때 쓰는 테스트 전용 팩토리. 오류 생성자는 패키지 안에서만 보이므로
 * 여기서 감싼다.
 */
public final class CoverLetterAiTestErrors {
  private CoverLetterAiTestErrors() {}

  /** 모델에 닿지 못한 실패(연결 실패·시간 초과). */
  public static CoverLetterAiException unavailable() {
    return CoverLetterAiException.unavailable();
  }

  /** 모델을 호출한 뒤의 실패(분량 미달). */
  public static CoverLetterAiException lengthTargetNotMet() {
    return CoverLetterAiException.lengthTargetNotMet();
  }
}
