package com.jobis.api.admin.privacy;

import com.jobis.api.admin.privacy.PrivacyAccessLogViews.LogPage;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 개인정보 조회 기록 점검. 최고 관리자 검사는 보안 설정의 /api/v1/admin/privacy-access-logs 규칙이 한다 (ADR-0088). */
@RestController
@RequestMapping("/api/v1/admin/privacy-access-logs")
public class PrivacyAccessLogController {

  private final PrivacyAccessLogService logService;

  public PrivacyAccessLogController(PrivacyAccessLogService logService) {
    this.logService = logService;
  }

  @GetMapping
  LogPage search(
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE)
          LocalDate from,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
      @RequestParam(required = false) Long adminId,
      @RequestParam(required = false) PrivacyAccessAction action,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "50") int size) {
    return logService.search(from, to, adminId, action, page, size);
  }
}
