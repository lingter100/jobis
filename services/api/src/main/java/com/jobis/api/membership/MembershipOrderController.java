package com.jobis.api.membership;

import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * PLUS 이용권 테스트 결제 (WF-MEM-02·03, docs/contracts/membership.md). 회원 ID는 세션에서 얻고 쓰기 요청은 CSRF 헤더를
 * 쓴다.
 */
@RestController
@RequestMapping("/api/v1/membership/orders")
public class MembershipOrderController {
  private final MembershipOrderService service;

  public MembershipOrderController(MembershipOrderService service) {
    this.service = service;
  }

  @PostMapping
  ResponseEntity<MembershipOrderService.Created> create(
      @AuthenticationPrincipal AuthenticatedMember member, @RequestBody CreateRequest body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .cacheControl(CacheControl.noStore())
        .body(service.create(member.id(), body.plan()));
  }

  @PostMapping("/{orderId}/confirm")
  ResponseEntity<MembershipOrderService.Confirmed> confirm(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable String orderId,
      @Valid @RequestBody ConfirmRequest body) {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(service.confirm(member.id(), orderId, body.paymentKey(), body.amount()));
  }

  @PostMapping("/{orderId}/fail")
  ResponseEntity<FailResponse> fail(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable String orderId,
      @RequestBody FailRequest body) {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(new FailResponse(service.fail(member.id(), orderId, body.code(), body.message())));
  }

  /** 회원 직접 전액 환불 (WF-MEM-04). 본문은 선택이다. */
  @PostMapping("/{orderId}/cancel")
  ResponseEntity<MembershipOrderService.Confirmed> cancel(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable String orderId,
      @Valid @RequestBody(required = false) CancelRequest body) {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(service.cancel(member.id(), orderId, body == null ? null : body.reason()));
  }

  @GetMapping
  ResponseEntity<MembershipOrderService.OrderPage> list(
      @AuthenticationPrincipal AuthenticatedMember member,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(service.list(member.id(), page, size));
  }

  record CreateRequest(String plan) {}

  record ConfirmRequest(
      @NotBlank @Size(max = 200) String paymentKey, @NotNull @Positive Long amount) {}

  record FailRequest(String code, String message) {}

  record CancelRequest(@Size(max = 200, message = "환불 사유는 200자 이하여야 합니다.") String reason) {}

  record FailResponse(MembershipOrderView order) {}
}
