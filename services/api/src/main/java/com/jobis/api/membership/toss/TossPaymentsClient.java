package com.jobis.api.membership.toss;

/**
 * 토스페이먼츠 결제 승인·조회 (https://docs.tosspayments.com/reference). 테스트에서는 이 인터페이스를 목으로 바꿔 실제 토스를
 * 호출하지 않는다.
 */
public interface TossPaymentsClient {

  /**
   * {@code POST /v1/payments/confirm}.
   *
   * @param idempotencyKey 같은 승인을 다시 보낼 때 같은 값을 쓴다. 토스는 15일 동안 첫 응답을 돌려준다
   * @throws TossPaymentsException.Rejected 토스가 승인을 확정적으로 거절함
   * @throws TossPaymentsException.Unknown 응답을 받지 못했거나 결과를 알 수 없음. 조회로 확인해야 한다
   */
  TossPayment confirm(String paymentKey, String orderId, long amount, String idempotencyKey);

  /**
   * {@code GET /v1/payments/{paymentKey}}. 결제위젯 시크릿 키로는 orderId 조회를 쓸 수 없어 paymentKey로 조회한다.
   *
   * @throws TossPaymentsException 조회 실패. 결과는 여전히 알 수 없다
   */
  TossPayment lookup(String paymentKey);
}
