package com.jobis.api.membership;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.membership.toss.TossPaymentsProperties;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 내 멤버십 조회(WF-MEM-01)와 등급 비교(WF-MEM-02, 비로그인 허용). docs/contracts/membership.md. 회원 ID는 세션에서
 * 얻는다.
 */
@RestController
@RequestMapping("/api/v1/membership")
public class MembershipController {
  private final MembershipService service;
  private final MembershipProperties properties;
  private final TossPaymentsProperties toss;

  public MembershipController(
      MembershipService service, MembershipProperties properties, TossPaymentsProperties toss) {
    this.service = service;
    this.properties = properties;
    this.toss = toss;
  }

  @GetMapping
  ResponseEntity<MembershipView> mine(@AuthenticationPrincipal AuthenticatedMember member) {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.view(member.id()));
  }

  @GetMapping("/plans")
  ResponseEntity<MembershipPlansView> plans() {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(MembershipPlansView.of(properties, toss.configured()));
  }
}
