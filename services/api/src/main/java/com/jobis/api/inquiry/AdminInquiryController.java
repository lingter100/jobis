package com.jobis.api.inquiry;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.inquiry.AdminInquiryViews.AdminInquiryDetail;
import com.jobis.api.inquiry.AdminInquiryViews.AdminInquiryPage;
import com.jobis.api.inquiry.AdminInquiryViews.AdminInquirySummary;
import com.jobis.api.inquiry.InquiryViews.MessageResult;
import com.jobis.api.inquiry.InquiryViews.MessageView;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** 관리자 문의 관리. 관리자 역할 검사는 보안 설정의 /api/v1/admin/** 규칙이 한다. */
@RestController
@RequestMapping("/api/v1/admin/inquiries")
public class AdminInquiryController {

  private final AdminInquiryService adminInquiryService;

  public AdminInquiryController(AdminInquiryService adminInquiryService) {
    this.adminInquiryService = adminInquiryService;
  }

  @GetMapping
  AdminInquiryPage list(
      @RequestParam(required = false) InquiryStatus status,
      @RequestParam(required = false) InquiryType type,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return adminInquiryService.list(status, type, page, size);
  }

  @GetMapping("/{inquiryId}")
  AdminInquiryDetail detail(@PathVariable Long inquiryId) {
    return adminInquiryService.detail(inquiryId);
  }

  @GetMapping("/{inquiryId}/attachments/{attachmentId}")
  ResponseEntity<byte[]> attachment(
      @PathVariable Long inquiryId, @PathVariable Long attachmentId) {
    InquiryAttachment attachment = adminInquiryService.attachment(inquiryId, attachmentId);
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType(attachment.getContentType()))
        .header("X-Content-Type-Options", "nosniff")
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            ContentDisposition.inline()
                .filename(attachment.getOriginalName(), StandardCharsets.UTF_8)
                .build()
                .toString())
        .body(attachment.getContent());
  }

  /** 답변을 이어 쓴다. 새로 저장하면 201, 같은 요청 ID의 재전송이면 처음 글을 200으로 준다. */
  @PostMapping(value = "/{inquiryId}/messages", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  ResponseEntity<MessageView> answer(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long inquiryId,
      @Valid @RequestPart("message") InquiryMessageRequest request,
      @RequestPart(value = "attachments", required = false) List<MultipartFile> attachments) {
    MessageResult result = adminInquiryService.answer(admin.id(), inquiryId, request, attachments);
    return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
        .body(result.message());
  }

  @PutMapping("/{inquiryId}/status")
  AdminInquirySummary changeStatus(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long inquiryId,
      @Valid @RequestBody InquiryStatusRequest request) {
    return adminInquiryService.changeStatus(admin.id(), inquiryId, request);
  }
}
