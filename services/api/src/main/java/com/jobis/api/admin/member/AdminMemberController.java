package com.jobis.api.admin.member;

import com.jobis.api.admin.privacy.PrivacyAccessAction;
import com.jobis.api.admin.privacy.PrivacyAccessLogService;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 관리자 회원 관리. 관리자 역할 검사는 보안 설정의 /api/v1/admin/** 규칙이 한다. 회원 목록·단건·상세 조회와 전체 이메일 보기는 개인정보
 * 조회 기록에 남긴다 (ADR-0088).
 */
@RestController
@RequestMapping("/api/v1/admin/members")
public class AdminMemberController {

  private final AdminMemberService memberService;
  private final AdminMemberDetailService detailService;
  private final PrivacyAccessLogService accessLog;

  public AdminMemberController(
      AdminMemberService memberService,
      AdminMemberDetailService detailService,
      PrivacyAccessLogService accessLog) {
    this.memberService = memberService;
    this.detailService = detailService;
    this.accessLog = accessLog;
  }

  @GetMapping
  AdminMemberPage search(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @RequestParam(required = false) String query,
      @RequestParam(required = false) MemberStatus status,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size,
      HttpServletRequest request) {
    AdminMemberPage result = memberService.search(query, status, page, size);
    Map<String, Object> detail = new LinkedHashMap<>();
    if (query != null && !query.isBlank()) detail.put("query", query.strip());
    if (status != null) detail.put("status", status.name());
    detail.put("page", result.page());
    detail.put("memberIds", result.items().stream().map(AdminMemberView::id).toList());
    accessLog.record(
        admin.id(), PrivacyAccessAction.MEMBER_LIST, null, null, detail, request.getRemoteAddr());
    return result;
  }

  @GetMapping("/{memberId}")
  AdminMemberView get(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      HttpServletRequest request) {
    AdminMemberView member = memberService.get(memberId);
    recordMember(admin, PrivacyAccessAction.MEMBER_DETAIL, memberId, request);
    return member;
  }

  /** 회원 상세: 기본 정보(이메일 가림)·제재 이력·받은 신고·문의 목록. */
  @GetMapping("/{memberId}/detail")
  AdminMemberDetail detail(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      HttpServletRequest request) {
    AdminMemberDetail detail = detailService.detail(memberId);
    recordMember(admin, PrivacyAccessAction.MEMBER_DETAIL, memberId, request);
    return detail;
  }

  /** 전체 이메일. 관리자가 '보기'를 누를 때만 부른다. */
  @GetMapping("/{memberId}/email")
  Map<String, String> email(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      HttpServletRequest request) {
    String email = memberService.email(memberId);
    recordMember(admin, PrivacyAccessAction.MEMBER_EMAIL_VIEW, memberId, request);
    return Map.of("email", email);
  }

  /** 없는 회원이면 조회가 먼저 404로 끝나 기록하지 않는다. */
  private void recordMember(
      AuthenticatedMember admin,
      PrivacyAccessAction action,
      Long memberId,
      HttpServletRequest request) {
    accessLog.record(admin.id(), action, "MEMBER", memberId, null, request.getRemoteAddr());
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
