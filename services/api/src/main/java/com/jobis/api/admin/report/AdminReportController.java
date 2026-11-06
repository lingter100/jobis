package com.jobis.api.admin.report;

import com.jobis.api.admin.member.SuspendMemberRequest;
import com.jobis.api.admin.report.AdminReportViews.BundlePage;
import com.jobis.api.admin.report.AdminReportViews.Detail;
import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.domain.ReportStatus;
import com.jobis.api.community.domain.ReportTargetType;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 관리자 신고 관리 (WF-ADM-13). 관리자 역할 검사는 보안 설정의 /api/v1/admin/** 규칙이 한다. */
@RestController
@RequestMapping("/api/v1/admin/reports")
public class AdminReportController {

  private final AdminReportService reportService;

  public AdminReportController(AdminReportService reportService) {
    this.reportService = reportService;
  }

  @GetMapping
  BundlePage list(
      @RequestParam(required = false) ReportStatus status,
      @RequestParam(required = false) ReportTargetType targetType,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return reportService.list(status, targetType, page, size);
  }

  @GetMapping("/{targetType}/{targetId}")
  Detail detail(@PathVariable ReportTargetType targetType, @PathVariable Long targetId) {
    return reportService.detail(targetType, targetId);
  }

  @PostMapping("/{targetType}/{targetId}/hide")
  Detail hide(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable ReportTargetType targetType,
      @PathVariable Long targetId,
      @Valid @RequestBody ReportActionRequest request) {
    return reportService.hide(admin.id(), targetType, targetId, request.reason());
  }

  @PostMapping("/{targetType}/{targetId}/restore")
  Detail restore(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable ReportTargetType targetType,
      @PathVariable Long targetId,
      @Valid @RequestBody ReportActionRequest request) {
    return reportService.restore(admin.id(), targetType, targetId, request.reason());
  }

  @PostMapping("/MEMBER/{memberId}/suspend-member")
  Detail suspendMember(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @Valid @RequestBody SuspendMemberRequest request) {
    return reportService.suspendMember(
        admin.id(), memberId, request.typeOrDefault(), request.reason());
  }

  @PostMapping("/{targetType}/{targetId}/reject")
  Detail reject(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable ReportTargetType targetType,
      @PathVariable Long targetId,
      @Valid @RequestBody ReportActionRequest request) {
    return reportService.reject(admin.id(), targetType, targetId, request.reason());
  }
}
