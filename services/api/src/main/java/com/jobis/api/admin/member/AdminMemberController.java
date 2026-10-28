package com.jobis.api.admin.member;

import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 관리자 회원 관리. 관리자 역할 검사는 보안 설정의 /api/v1/admin/** 규칙이 한다. */
@RestController
@RequestMapping("/api/v1/admin/members")
public class AdminMemberController {

  private final AdminMemberService memberService;

  public AdminMemberController(AdminMemberService memberService) {
    this.memberService = memberService;
  }

  @GetMapping
  AdminMemberPage search(
      @RequestParam(required = false) String query,
      @RequestParam(required = false) MemberStatus status,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return memberService.search(query, status, page, size);
  }

  /** 신고 관리에서 넘어온 회원을 바로 보여줄 때 쓴다. */
  @GetMapping("/{memberId}")
  AdminMemberView get(@PathVariable Long memberId) {
    return memberService.get(memberId);
  }

  @PostMapping("/{memberId}/suspend")
  AdminMemberView suspend(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @Valid @RequestBody SuspendMemberRequest request) {
    return memberService.suspend(admin.id(), memberId, request.reason());
  }

  @PostMapping("/{memberId}/unsuspend")
  AdminMemberView unsuspend(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @RequestBody(required = false) @Valid UnsuspendMemberRequest request) {
    return memberService.unsuspend(admin.id(), memberId, request == null ? null : request.reason());
  }
}
