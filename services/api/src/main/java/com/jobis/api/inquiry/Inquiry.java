package com.jobis.api.inquiry;

import com.jobis.api.common.privacy.EncryptedStringConverter;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

/** 회원 문의 (WF-SUP-02~04). 첫 질문은 content, 이후 대화는 {@link InquiryMessage}에 둔다 (ADR-0073). */
@Entity
@Table(
    name = "inquiry",
    uniqueConstraints =
        @UniqueConstraint(
            name = "uk_inquiry_request",
            columnNames = {"member_id", "client_request_id"}))
public class Inquiry {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "inquiry_no", nullable = false, unique = true, length = 20)
  private String inquiryNo;

  @Column(name = "member_id", nullable = false)
  private Long memberId;

  @Column(name = "client_request_id", nullable = false, columnDefinition = "CHAR(36)")
  private String clientRequestId;

  @Enumerated(EnumType.STRING)
  @Column(name = "inquiry_type", nullable = false, length = 30)
  private InquiryType type;

  /** 문의 내용. DB에는 암호문으로 저장한다 (ADR-0165). */
  @Convert(converter = EncryptedStringConverter.class)
  @Column(name = "content_enc", nullable = false, columnDefinition = "MEDIUMTEXT")
  private String content;

  /** 답변 등록 안내를 받을 이메일. DB에는 암호문으로 저장한다 (ADR-0163). */
  @Convert(converter = EncryptedStringConverter.class)
  @Column(name = "reply_email_enc", length = 1500)
  private String replyEmail;

  @Column(name = "posting_id", length = 191)
  private String postingId;

  @Column(name = "posting_url", length = 2048)
  private String postingUrl;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  private InquiryStatus status;

  @Column(name = "answered_at")
  private Instant answeredAt;

  @Column(name = "last_answered_at")
  private Instant lastAnsweredAt;

  @Column(name = "closed_at")
  private Instant closedAt;

  @Column(name = "closed_reason", length = 500)
  private String closedReason;

  @Column(name = "privacy_agreed_at", nullable = false)
  private Instant privacyAgreedAt;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  protected Inquiry() {}

  public Inquiry(
      String inquiryNo,
      Long memberId,
      String clientRequestId,
      InquiryType type,
      String content,
      String replyEmail,
      String postingId,
      String postingUrl,
      Instant now) {
    this.inquiryNo = inquiryNo;
    this.memberId = memberId;
    this.clientRequestId = clientRequestId;
    this.type = type;
    this.content = content;
    this.replyEmail = replyEmail;
    this.postingId = postingId;
    this.postingUrl = postingUrl;
    this.status = InquiryStatus.RECEIVED;
    this.privacyAgreedAt = now;
    this.createdAt = now;
    this.updatedAt = now;
  }

  /** 사용자가 이어서 물으면 관리자 접수 목록에 다시 올라오도록 접수로 되돌린다. */
  public void receiveFollowUp(Instant now) {
    this.status = InquiryStatus.RECEIVED;
    this.updatedAt = now;
  }

  /** 관리자 답변. 첫 답변 시각은 한 번만 정하고, 자동 종료 기준인 마지막 답변 시각은 매번 바꾼다. */
  public void answer(Instant now) {
    if (answeredAt == null) {
      answeredAt = now;
    }
    lastAnsweredAt = now;
    status = InquiryStatus.ANSWERED;
    updatedAt = now;
  }

  /** 관리자가 접수·처리 중을 오간다. 허용 여부는 서비스가 먼저 확인한다. */
  public void moveTo(InquiryStatus next, Instant now) {
    status = next;
    updatedAt = now;
  }

  /** 종료. 이 시각부터 보관 기간을 센다 (ADR-0073). */
  public void close(String reason, Instant now) {
    status = InquiryStatus.CLOSED;
    closedAt = now;
    closedReason = reason;
    updatedAt = now;
  }

  public boolean isClosed() {
    return status == InquiryStatus.CLOSED;
  }

  public Long getId() {
    return id;
  }

  public String getInquiryNo() {
    return inquiryNo;
  }

  public Long getMemberId() {
    return memberId;
  }

  public InquiryType getType() {
    return type;
  }

  public String getContent() {
    return content;
  }

  public String getReplyEmail() {
    return replyEmail;
  }

  public String getPostingId() {
    return postingId;
  }

  public String getPostingUrl() {
    return postingUrl;
  }

  public InquiryStatus getStatus() {
    return status;
  }

  public Instant getAnsweredAt() {
    return answeredAt;
  }

  public Instant getLastAnsweredAt() {
    return lastAnsweredAt;
  }

  public Instant getClosedAt() {
    return closedAt;
  }

  public String getClosedReason() {
    return closedReason;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }
}
