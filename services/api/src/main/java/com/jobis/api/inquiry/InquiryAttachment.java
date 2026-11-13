package com.jobis.api.inquiry;

import com.jobis.api.common.privacy.EncryptedBytesConverter;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/**
 * 문의 첨부 이미지. 파일 내용은 중앙 DB에 둔다 (ADR-0072). messageId가 없으면 첫 문의, 있으면 그 대화 글의 첨부다 (ADR-0073).
 * 목록에는 내용을 읽지 않도록 {@link AttachmentMeta}로 조회한다.
 */
@Entity
@Table(name = "inquiry_attachment")
public class InquiryAttachment {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "inquiry_id", nullable = false)
  private Long inquiryId;

  @Column(name = "message_id")
  private Long messageId;

  /** 이미지 파일 내용. DB에는 다른 암호문과 같은 글자 형식으로 저장한다 (ADR-0161). */
  @Convert(converter = EncryptedBytesConverter.class)
  @Column(name = "content_enc", nullable = false, columnDefinition = "MEDIUMTEXT")
  private byte[] content;

  @Column(name = "original_name", nullable = false, length = 255)
  private String originalName;

  @Column(name = "content_type", nullable = false, length = 50)
  private String contentType;

  @Column(name = "size_bytes", nullable = false)
  private int sizeBytes;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  protected InquiryAttachment() {}

  public InquiryAttachment(
      Long inquiryId,
      Long messageId,
      byte[] content,
      String originalName,
      String contentType,
      Instant now) {
    this.inquiryId = inquiryId;
    this.messageId = messageId;
    this.content = content;
    this.originalName = originalName;
    this.contentType = contentType;
    this.sizeBytes = content.length;
    this.createdAt = now;
  }

  public byte[] getContent() {
    return content;
  }

  public String getOriginalName() {
    return originalName;
  }

  public String getContentType() {
    return contentType;
  }
}
