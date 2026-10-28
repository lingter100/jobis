package com.jobis.api.inquiry;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

/** 회원 문의 (WF-SUP-02~04). 답변·상태 변경은 관리자 기능(WF-ADM-09)에서 한다. */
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

  @Column(nullable = false, columnDefinition = "TEXT")
  private String content;

  @Column(name = "reply_email", nullable = false, length = 255)
  private String replyEmail;

  @Column(name = "posting_id", length = 191)
  private String postingId;

  @Column(name = "posting_url", length = 2048)
  private String postingUrl;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  private InquiryStatus status;

  @Column(columnDefinition = "TEXT")
  private String answer;

  @Column(name = "answered_by")
  private Long answeredBy;

  @Column(name = "answered_at")
  private Instant answeredAt;

  @Column(name = "closed_at")
  private Instant closedAt;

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

  public String getAnswer() {
    return answer;
  }

  public Instant getAnsweredAt() {
    return answeredAt;
  }

  public Instant getClosedAt() {
    return closedAt;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }
}
