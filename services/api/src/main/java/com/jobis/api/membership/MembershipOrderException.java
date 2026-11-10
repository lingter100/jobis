package com.jobis.api.membership;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;

/** 이용권 주문·결제 오류 (docs/contracts/membership.md). 코드와 상태는 계약을 따른다. */
public class MembershipOrderException extends RuntimeException {
  private final HttpStatus status;
  private final String code;
  private final Map<String, String> details;

  private MembershipOrderException(
      HttpStatus status, String code, String message, Map<String, String> details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  public HttpStatus status() {
    return status;
  }

  public String code() {
    return code;
  }

  public Map<String, String> details() {
    return details;
  }

  static MembershipOrderException planInvalid() {
    return new MembershipOrderException(
        HttpStatus.BAD_REQUEST, "MEMBERSHIP_PLAN_INVALID", "지원하지 않는 이용권입니다.", Map.of());
  }

  static MembershipOrderException notConfigured() {
    return new MembershipOrderException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "PAYMENT_NOT_CONFIGURED",
        "지금은 테스트 결제를 사용할 수 없습니다.",
        Map.of());
  }

  static MembershipOrderException notFound() {
    return new MembershipOrderException(
        HttpStatus.NOT_FOUND, "MEMBERSHIP_ORDER_NOT_FOUND", "주문을 찾을 수 없습니다.", Map.of());
  }

  static MembershipOrderException amountMismatch() {
    return new MembershipOrderException(
        HttpStatus.BAD_REQUEST,
        "PAYMENT_AMOUNT_MISMATCH",
        "결제 금액이 주문 금액과 달라 결제를 승인하지 않았습니다.",
        Map.of());
  }

  static MembershipOrderException notReady() {
    return new MembershipOrderException(
        HttpStatus.CONFLICT,
        "MEMBERSHIP_ORDER_NOT_READY",
        "이미 처리된 주문입니다. 결제 내역을 확인해 주세요.",
        Map.of());
  }

  static MembershipOrderException rejected(String tossCode, String tossMessage) {
    Map<String, String> details = new LinkedHashMap<>();
    details.put("code", tossCode == null ? "" : tossCode);
    details.put("message", tossMessage == null ? "" : tossMessage);
    return new MembershipOrderException(
        HttpStatus.PAYMENT_REQUIRED,
        "PAYMENT_REJECTED",
        tossMessage == null || tossMessage.isBlank() ? "결제가 승인되지 않았습니다." : tossMessage,
        details);
  }

  static MembershipOrderException unavailable() {
    return new MembershipOrderException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "PAYMENT_UNAVAILABLE",
        "결제 결과를 확인하지 못했습니다. 다시 결제하지 말고 잠시 후 결과 확인을 다시 시도해 주세요.",
        Map.of());
  }

  static MembershipOrderException invalidPage() {
    return new MembershipOrderException(
        HttpStatus.BAD_REQUEST,
        "INVALID_REQUEST",
        "입력값을 확인해 주세요.",
        Map.of("size", "1~50 사이로 요청해 주세요."));
  }
}
