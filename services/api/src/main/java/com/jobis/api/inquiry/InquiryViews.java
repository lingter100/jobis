package com.jobis.api.inquiry;

import java.time.Instant;
import java.util.List;

/** 문의 응답 형식. 사용자 본인 응답이라 답변자 회원 ID는 넣지 않는다. */
public final class InquiryViews {

  private InquiryViews() {}

  public record InquiryReceipt(
      Long id, String inquiryNo, InquiryStatus status, Instant createdAt) {
    static InquiryReceipt from(Inquiry inquiry) {
      return new InquiryReceipt(
          inquiry.getId(), inquiry.getInquiryNo(), inquiry.getStatus(), inquiry.getCreatedAt());
    }
  }

  /** 접수 결과와 새로 접수했는지(false면 같은 요청의 재전송). */
  public record SubmitResult(InquiryReceipt receipt, boolean created) {}

  public record MyInquirySummary(
      Long id,
      String inquiryNo,
      InquiryType type,
      InquiryStatus status,
      Instant createdAt,
      Instant answeredAt) {
    static MyInquirySummary from(Inquiry inquiry) {
      return new MyInquirySummary(
          inquiry.getId(),
          inquiry.getInquiryNo(),
          inquiry.getType(),
          inquiry.getStatus(),
          inquiry.getCreatedAt(),
          inquiry.getAnsweredAt());
    }
  }

  public record MyInquiryPage(
      List<MyInquirySummary> items, int page, int size, boolean hasNext) {}

  public record MyInquiryDetail(
      Long id,
      String inquiryNo,
      InquiryType type,
      InquiryStatus status,
      String content,
      String replyEmail,
      String postingId,
      String postingUrl,
      String answer,
      Instant answeredAt,
      Instant createdAt,
      List<AttachmentMeta> attachments) {
    static MyInquiryDetail from(Inquiry inquiry, List<AttachmentMeta> attachments) {
      return new MyInquiryDetail(
          inquiry.getId(),
          inquiry.getInquiryNo(),
          inquiry.getType(),
          inquiry.getStatus(),
          inquiry.getContent(),
          inquiry.getReplyEmail(),
          inquiry.getPostingId(),
          inquiry.getPostingUrl(),
          inquiry.getAnswer(),
          inquiry.getAnsweredAt(),
          inquiry.getCreatedAt(),
          attachments);
    }
  }
}
