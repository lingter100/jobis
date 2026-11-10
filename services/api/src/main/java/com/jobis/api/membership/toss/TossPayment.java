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
 * @param canceledAt 마지막 취소 시각({@code cancels[]}의 가장 늦은 {@code canceledAt}). 취소하지 않았으면 null
 */
public record TossPayment(
    String paymentKey,
    String orderId,
    String status,
    long totalAmount,
    String method,
    Instant approvedAt,
    String failureCode,
    String failureMessage,
    Instant canceledAt) {

  /** 취소 정보가 없는 결제(승인·조회 결과). */
  public TossPayment(
      String paymentKey,
      String orderId,
      String status,
      long totalAmount,
      String method,
      Instant approvedAt,
      String failureCode,
      String failureMessage) {
    this(
        paymentKey,
        orderId,
        status,
        totalAmount,
        method,
        approvedAt,
        failureCode,
        failureMessage,
        null);
  }

  /** 전액 취소됨. */
  public boolean canceled() {
    return "CANCELED".equals(status);
  }

  public boolean done() {
    return "DONE".equals(status);
  }

  /** 승인되지 않고 끝난 결제. 다시 승인할 수 없다. */
  public boolean ended() {
    return "ABORTED".equals(status) || "EXPIRED".equals(status);
  }
}
