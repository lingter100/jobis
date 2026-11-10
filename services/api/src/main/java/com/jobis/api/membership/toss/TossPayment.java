package com.jobis.api.membership.toss;

import java.time.Instant;

/**
 * 토스페이먼츠 Payment 객체 중 승인 확인에 쓰는 값.
 *
 * @param status READY, IN_PROGRESS, WAITING_FOR_DEPOSIT, DONE, CANCELED, PARTIAL_CANCELED, ABORTED, EXPIRED
 * @param method 결제수단(카드·간편결제 등 한국어 값). 없을 수 있다
 * @param approvedAt 승인 시각. 승인 전이면 null
 * @param failureCode 실패 사유 코드. 실패하지 않았으면 null
 * @param failureMessage 실패 사유. 실패하지 않았으면 null
 */
public record TossPayment(
    String paymentKey,
    String orderId,
    String status,
    long totalAmount,
    String method,
    Instant approvedAt,
    String failureCode,
    String failureMessage) {

  public boolean done() {
    return "DONE".equals(status);
  }

  /** 승인되지 않고 끝난 결제. 다시 승인할 수 없다. */
  public boolean ended() {
    return "ABORTED".equals(status) || "EXPIRED".equals(status);
  }
}
