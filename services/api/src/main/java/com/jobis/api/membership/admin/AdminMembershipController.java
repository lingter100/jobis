package com.jobis.api.membership.admin;

import com.jobis.api.admin.privacy.PrivacyAccessAction;
import com.jobis.api.admin.privacy.PrivacyAccessLogService;
import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.membership.AiTaskType;
import com.jobis.api.membership.admin.AdminMembershipViews.AiUsageItem;
import com.jobis.api.membership.admin.AdminMembershipViews.AiUsagePage;
import com.jobis.api.membership.admin.AdminMembershipViews.MemberMembership;
import com.jobis.api.membership.admin.AdminMembershipViews.PeriodView;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.format.annotation.DateTimeFormat;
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
 * 관리자 멤버십·AI 사용량 (WF-ADM-12, SC-29·SC-33, docs/contracts/membership.md 관리자 API). 관리자 역할 검사는 보안 설정의
 * /api/v1/admin/** 규칙이 하며 최고 관리자와 운영자가 모두 쓴다.
 */
@RestController
@RequestMapping("/api/v1/admin")
public class AdminMembershipController {
  private final AdminMembershipService memberships;
  private final AdminAiUsageService usage;
  private final PrivacyAccessLogService accessLog;

  public AdminMembershipController(
      AdminMembershipService memberships,
      AdminAiUsageService usage,
      PrivacyAccessLogService accessLog) {
    this.memberships = memberships;
    this.usage = usage;
    this.accessLog = accessLog;
  }

  /** 회원 상세 화면에서 함께 부른다. 개인정보 조회 기록은 회원 상세 조회(MEMBER_DETAIL)로 남는다. */
  @GetMapping("/members/{memberId}/membership")
  MemberMembership membership(@PathVariable long memberId) {
    return memberships.view(memberId);
  }

  @PostMapping("/members/{memberId}/membership/grants")
  ResponseEntity<PeriodView> grant(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable long memberId,
      @Valid @RequestBody MembershipGrantRequest request) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(memberships.grant(admin.id(), memberId, request.days(), request.reason()));
  }

  @PostMapping("/members/{memberId}/membership/grants/{periodId}/revoke")
  PeriodView revoke(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable long memberId,
      @PathVariable long periodId,
      @Valid @RequestBody MembershipRevokeRequest request) {
    return memberships.revoke(admin.id(), memberId, periodId, request.reason());
  }

  /**
   * 회원별·날짜별·작업별 AI 사용량. 가린 이메일·닉네임이 나오는 회원 목록이라 회원 목록과 같이 개인정보 조회 기록(MEMBER_LIST)에 남기고
   * 화면을 detail.screen=AI_USAGE로 구분한다 (ADR-0088).
   */
  @GetMapping("/ai-usage")
  AiUsagePage aiUsage(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
      @RequestParam(required = false) String query,
      @RequestParam(required = false) AiTaskType taskType,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size,
      HttpServletRequest request) {
    AiUsagePage result = usage.search(from, to, query, taskType, page, size);
    Map<String, Object> detail = new LinkedHashMap<>();
    detail.put("screen", "AI_USAGE");
    detail.put("from", result.from().toString());
    detail.put("to", result.to().toString());
    if (query != null && !query.isBlank()) detail.put("query", query.strip());
    if (taskType != null) detail.put("taskType", taskType.name());
    detail.put("page", result.page());
    detail.put(
        "memberIds", result.items().stream().map(AiUsageItem::memberId).distinct().toList());
    accessLog.record(
        admin.id(), PrivacyAccessAction.MEMBER_LIST, null, null, detail, request.getRemoteAddr());
    return result;
  }
}
