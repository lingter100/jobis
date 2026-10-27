package com.jobis.api.community.web;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.community.service.CommunityReportService;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 글·댓글·사용자 신고. 로그인 필요. */
@RestController
@RequestMapping("/api/v1/community/reports")
public class CommunityReportController {

  private final CommunityReportService reportService;

  public CommunityReportController(CommunityReportService reportService) {
    this.reportService = reportService;
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  Map<String, Long> report(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody ReportRequest request) {
    Long reportId =
        reportService.report(
            member.id(), request.targetType(), request.targetId(), request.reason());
    return Map.of("id", reportId);
  }
}
