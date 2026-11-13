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

/** 첫 질문 뒤의 대화 글(사용자 추가 질문·관리자 답변). 수정·삭제하지 않고 문의와 함께 지운다 (ADR-0073). */
@Entity
@Table(
    name = "inquiry_message",
    uniqueConstraints =
        @UniqueConstraint(
            name = "uk_inquiry_message_request",
            columnNames = {"inquiry_id", "client_request_id"}))
public class InquiryMessage {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "inquiry_id", nullable = false)
  private Long inquiryId;

  @Enumerated(EnumType.STRING)
  @Column(name = "author_type", nullable = false, length = 10)
  private InquiryAuthorType authorType;

  @Column(name = "author_member_id", nullable = false)
  private Long authorMemberId;

  /** 글 내용. DB에는 암호문으로 저장한다 (ADR-0161). */
  @Convert(converter = EncryptedStringConverter.class)
  @Column(name = "body_enc", nullable = false, columnDefinition = "MEDIUMTEXT")
  private String body;

  @Column(name = "client_request_id", nullable = false, columnDefinition = "CHAR(36)")
  private String clientRequestId;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  protected InquiryMessage() {}

  public InquiryMessage(
      Long inquiryId,
      InquiryAuthorType authorType,
      Long authorMemberId,
      String body,
      String clientRequestId,
      Instant now) {
    this.inquiryId = inquiryId;
    this.authorType = authorType;
    this.authorMemberId = authorMemberId;
    this.body = body;
    this.clientRequestId = clientRequestId;
    this.createdAt = now;
  }

  public Long getId() {
    return id;
  }

  public Long getInquiryId() {
    return inquiryId;
  }

  public InquiryAuthorType getAuthorType() {
    return authorType;
  }

  public Long getAuthorMemberId() {
    return authorMemberId;
  }

  public String getBody() {
    return body;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }
}
