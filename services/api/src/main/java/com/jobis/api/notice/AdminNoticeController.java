package com.jobis.api.notice;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.notice.NoticeViews.AdminNoticeDetail;
import com.jobis.api.notice.NoticeViews.AdminNoticePage;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 관리자 공지 관리. 관리자 역할 검사는 보안 설정의 /api/v1/admin/** 규칙이 한다. */
@RestController
@RequestMapping("/api/v1/admin/notices")
public class AdminNoticeController {

  private final NoticeService noticeService;

  public AdminNoticeController(NoticeService noticeService) {
    this.noticeService = noticeService;
  }

  @GetMapping
  AdminNoticePage list(
      @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
    return noticeService.all(page, size);
  }

  @GetMapping("/{noticeId}")
  AdminNoticeDetail detail(@PathVariable Long noticeId) {
    return noticeService.detail(noticeId);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  AdminNoticeDetail create(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @Valid @RequestBody NoticeRequest request) {
    return noticeService.create(admin.id(), request);
  }

  @PutMapping("/{noticeId}")
  AdminNoticeDetail update(
      @PathVariable Long noticeId, @Valid @RequestBody NoticeRequest request) {
    return noticeService.update(noticeId, request);
  }

  @DeleteMapping("/{noticeId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable Long noticeId) {
    noticeService.delete(noticeId);
  }

  @PostMapping("/{noticeId}/publish")
  AdminNoticeDetail publish(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long noticeId,
      @RequestBody(required = false) PublishNoticeRequest request) {
    return noticeService.publish(
        admin.id(), noticeId, request == null ? null : request.publishAt());
  }

  @PostMapping("/{noticeId}/unpublish")
  AdminNoticeDetail unpublish(
      @AuthenticationPrincipal AuthenticatedMember admin, @PathVariable Long noticeId) {
    return noticeService.unpublish(admin.id(), noticeId);
  }
}
