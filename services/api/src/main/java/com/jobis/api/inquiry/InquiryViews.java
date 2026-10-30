package com.jobis.api.inquiry;

import java.time.Instant;
import java.util.List;
import java.util.Objects;

/** 문의 응답 형식. 사용자 본인 응답이라 관리자 회원 ID는 넣지 않는다. */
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

  public record AttachmentView(Long id, String originalName, String contentType, int sizeBytes) {
    static AttachmentView from(AttachmentMeta meta) {
      return new AttachmentView(meta.id(), meta.originalName(), meta.contentType(), meta.sizeBytes());
    }
  }

  public record MessageView(
      Long id,
      InquiryAuthorType authorType,
      String body,
      Instant createdAt,
      List<AttachmentView> attachments) {
    static MessageView from(InquiryMessage message, List<AttachmentMeta> attachments) {
      return new MessageView(
          message.getId(),
          message.getAuthorType(),
          message.getBody(),
          message.getCreatedAt(),
          attachments.stream()
              .filter(meta -> Objects.equals(meta.messageId(), message.getId()))
              .map(AttachmentView::from)
              .toList());
    }
  }

  /** 대화 글 저장 결과와 새로 저장했는지(false면 같은 요청의 재전송). */
  public record MessageResult(MessageView message, boolean created) {}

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

  /**
   * 본인 문의 상세. content·attachments는 첫 질문, messages는 그 뒤 대화를 시간순으로 담는다.
   */
  public record MyInquiryDetail(
      Long id,
      String inquiryNo,
      InquiryType type,
      InquiryStatus status,
      String content,
      String replyEmail,
      String postingId,
      String postingUrl,
      Instant answeredAt,
      Instant closedAt,
      Instant createdAt,
      List<AttachmentView> attachments,
      List<MessageView> messages) {
    static MyInquiryDetail from(
        Inquiry inquiry, List<InquiryMessage> messages, List<AttachmentMeta> attachments) {
      return new MyInquiryDetail(
          inquiry.getId(),
          inquiry.getInquiryNo(),
          inquiry.getType(),
          inquiry.getStatus(),
          inquiry.getContent(),
          inquiry.getReplyEmail(),
          inquiry.getPostingId(),
          inquiry.getPostingUrl(),
          inquiry.getAnsweredAt(),
          inquiry.getClosedAt(),
          inquiry.getCreatedAt(),
          firstQuestionAttachments(attachments),
          messages.stream().map(message -> MessageView.from(message, attachments)).toList());
    }
  }

  static List<AttachmentView> firstQuestionAttachments(List<AttachmentMeta> attachments) {
    return attachments.stream()
        .filter(meta -> meta.messageId() == null)
        .map(AttachmentView::from)
        .toList();
  }
}
