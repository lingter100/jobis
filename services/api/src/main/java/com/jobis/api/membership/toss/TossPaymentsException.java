package com.jobis.api.membership.toss;

/** 토스페이먼츠 호출 실패. 토스가 준 code·message만 담고 응답 원문·키는 담지 않는다. */
public abstract sealed class TossPaymentsException extends RuntimeException {
  private final String code;

  TossPaymentsException(String code, String message) {
    super(message);
    this.code = code;
  }

  public String code() {
    return code;
  }

  /** 토스가 승인을 확정적으로 거절했다(카드사 거절, 세션 만료 등). 주문을 실패로 기록한다. */
  public static final class Rejected extends TossPaymentsException {
    public Rejected(String code, String message) {
      super(code, message);
    }
  }

  /** 시간 초과·연결 실패·5xx·이미 처리됨·키 오류처럼 결제 결과를 알 수 없다. 조회로 확인한다. */
  public static final class Unknown extends TossPaymentsException {
    public Unknown(String code, String message) {
      super(code, message);
    }
  }
}
