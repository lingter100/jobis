package com.jobis.api.inquiry;

import com.jobis.api.inquiry.InquiryViews.AttachmentView;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** 관리자 문의 응답 형식. 개인 이력·자소서는 넣지 않고 문의에 사용자가 직접 쓴 내용만 담는다. */
public final class AdminInquiryViews {

  private AdminInquiryViews() {}

  public record AdminInquirySummary(
      Long id,
      String inquiryNo,
      InquiryType type,
      InquiryStatus status,
      Long memberId,
      String replyEmail,
      Instant createdAt,
      Instant lastAnsweredAt,
      Instant closedAt) {
    static AdminInquirySummary from(Inquiry inquiry) {
      return new AdminInquirySummary(
          inquiry.getId(),
          inquiry.getInquiryNo(),
          inquiry.getType(),
          inquiry.getStatus(),
          inquiry.getMemberId(),
          inquiry.getReplyEmail(),
          inquiry.getCreatedAt(),
          inquiry.getLastAnsweredAt(),
          inquiry.getClosedAt());
    }
  }

  public record AdminInquiryPage(
      List<AdminInquirySummary> items, int page, int size, boolean hasNext) {}

  /** 관리자 글에는 쓴 관리자 닉네임을 붙여 누가 답했는지 보이게 한다. */
  public record AdminMessageView(
      Long id,
      InquiryAuthorType authorType,
      String authorNickname,
      String body,
      Instant createdAt,
      List<AttachmentView> attachments) {
    static AdminMessageView from(
        InquiryMessage message, List<AttachmentMeta> attachments, Map<Long, String> nicknames) {
      return new AdminMessageView(
          message.getId(),
          message.getAuthorType(),
          message.getAuthorType() == InquiryAuthorType.ADMIN
              ? nicknames.get(message.getAuthorMemberId())
              : null,
          message.getBody(),
          message.getCreatedAt(),
          attachments.stream()
              .filter(meta -> Objects.equals(meta.messageId(), message.getId()))
              .map(AttachmentView::from)
              .toList());
    }
  }

  public record AdminInquiryDetail(
      Long id,
      String inquiryNo,
      InquiryType type,
      InquiryStatus status,
      Long memberId,
      String replyEmail,
      String content,
      String postingId,
      String postingUrl,
      Instant createdAt,
      Instant answeredAt,
      Instant lastAnsweredAt,
      Instant closedAt,
      String closedReason,
      List<AttachmentView> attachments,
      List<AdminMessageView> messages) {
    static AdminInquiryDetail from(
        Inquiry inquiry,
        List<InquiryMessage> messages,
        List<AttachmentMeta> attachments,
        Map<Long, String> nicknames) {
      return new AdminInquiryDetail(
          inquiry.getId(),
          inquiry.getInquiryNo(),
          inquiry.getType(),
          inquiry.getStatus(),
          inquiry.getMemberId(),
          inquiry.getReplyEmail(),
          inquiry.getContent(),
          inquiry.getPostingId(),
          inquiry.getPostingUrl(),
          inquiry.getCreatedAt(),
          inquiry.getAnsweredAt(),
          inquiry.getLastAnsweredAt(),
          inquiry.getClosedAt(),
          inquiry.getClosedReason(),
          InquiryViews.firstQuestionAttachments(attachments),
          messages.stream()
              .map(message -> AdminMessageView.from(message, attachments, nicknames))
              .toList());
    }
  }
}
