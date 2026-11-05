package com.jobis.api.admin.member;

import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.validation.Valid;
import java.util.Map;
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
  private final AdminMemberDetailService detailService;

  public AdminMemberController(
      AdminMemberService memberService, AdminMemberDetailService detailService) {
    this.memberService = memberService;
    this.detailService = detailService;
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

  /** 회원 상세: 기본 정보(이메일 가림)·제재 이력·받은 신고·문의 목록. */
  @GetMapping("/{memberId}/detail")
  AdminMemberDetail detail(@PathVariable Long memberId) {
    return detailService.detail(memberId);
  }

  /** 전체 이메일. 관리자가 '보기'를 누를 때만 부른다. */
  @GetMapping("/{memberId}/email")
  Map<String, String> email(@PathVariable Long memberId) {
    return Map.of("email", memberService.email(memberId));
  }

  /** 경고·기간 정지·영구 정지. 종류를 생략하면 영구 정지다. */
  @PostMapping("/{memberId}/suspend")
  AdminMemberView suspend(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @Valid @RequestBody SuspendMemberRequest request) {
    return memberService.suspend(
        admin.id(), memberId, request.typeOrDefault(), request.reason());
  }

  @PostMapping("/{memberId}/unsuspend")
  AdminMemberView unsuspend(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @RequestBody(required = false) @Valid UnsuspendMemberRequest request) {
    return memberService.unsuspend(admin.id(), memberId, request == null ? null : request.reason());
  }
}
