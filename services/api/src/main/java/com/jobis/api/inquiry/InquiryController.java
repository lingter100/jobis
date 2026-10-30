package com.jobis.api.inquiry;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.inquiry.InquiryViews.InquiryReceipt;
import com.jobis.api.inquiry.InquiryViews.MessageResult;
import com.jobis.api.inquiry.InquiryViews.MessageView;
import com.jobis.api.inquiry.InquiryViews.MyInquiryDetail;
import com.jobis.api.inquiry.InquiryViews.MyInquiryPage;
import com.jobis.api.inquiry.InquiryViews.SubmitResult;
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
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** 회원 문의 접수와 내 문의 조회. 로그인 필요, 본인 문의만 볼 수 있다. */
@RestController
@RequestMapping("/api/v1/inquiries")
public class InquiryController {

  private final InquiryService inquiryService;

  public InquiryController(InquiryService inquiryService) {
    this.inquiryService = inquiryService;
  }

  /** 새로 접수하면 201, 같은 요청 ID의 재전송이면 처음 결과를 200으로 준다. */
  @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  ResponseEntity<InquiryReceipt> submit(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestPart("inquiry") InquiryRequest request,
      @RequestPart(value = "attachments", required = false) List<MultipartFile> attachments) {
    SubmitResult result = inquiryService.submit(member.id(), request, attachments);
    return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
        .body(result.receipt());
  }

  /** 본인 문의에 이어서 묻는다. 새로 저장하면 201, 같은 요청 ID의 재전송이면 처음 글을 200으로 준다. */
  @PostMapping(value = "/{inquiryId}/messages", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  ResponseEntity<MessageView> followUp(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable Long inquiryId,
      @Valid @RequestPart("message") InquiryMessageRequest request,
      @RequestPart(value = "attachments", required = false) List<MultipartFile> attachments) {
    MessageResult result = inquiryService.followUp(member.id(), inquiryId, request, attachments);
    return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
        .body(result.message());
  }

  @GetMapping
  MyInquiryPage mine(
      @AuthenticationPrincipal AuthenticatedMember member,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    return inquiryService.mine(member.id(), page, size);
  }

  @GetMapping("/{inquiryId}")
  MyInquiryDetail detail(
      @AuthenticationPrincipal AuthenticatedMember member, @PathVariable Long inquiryId) {
    return inquiryService.detail(member.id(), inquiryId);
  }

  /** 저장할 때 형식을 확인한 이미지만 내려준다. 브라우저가 다른 형식으로 해석하지 않게 nosniff를 붙인다. */
  @GetMapping("/{inquiryId}/attachments/{attachmentId}")
  ResponseEntity<byte[]> attachment(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable Long inquiryId,
      @PathVariable Long attachmentId) {
    InquiryAttachment attachment = inquiryService.attachment(member.id(), inquiryId, attachmentId);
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
}
