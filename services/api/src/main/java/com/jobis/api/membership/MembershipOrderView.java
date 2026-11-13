package com.jobis.api.membership;

import java.time.Instant;

/**
 * 결제 내역 한 건 (docs/contracts/membership.md). 모든 주문은 테스트 결제다.
 *
 * @param status READY(결제 대기) | PAID | FAILED | CANCELED
 * @param refundable 지금 환불 조건(결제 후 7일 이내·AI 요청 0회·이어 산 기간 없음)을 만족하는지
 * @param refundPending 환불을 요청해 이용 기간은 회수했지만 토스 취소 결과를 아직 확인하지 못한 상태. 다시 환불을 요청하면 결과를
 *     확인한다
 */
public record MembershipOrderView(
    String orderId,
    String orderName,
    int amount,
    String status,
    boolean testPayment,
    String method,
    Instant createdAt,
    Instant approvedAt,
    Instant canceledAt,
    boolean refundable,
    boolean refundPending) {}
