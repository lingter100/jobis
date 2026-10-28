package com.jobis.api.community.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/**
 * 글·댓글·사용자 신고. 대상이 여러 테이블이라 대상 ID에 FK를 걸지 않는다. 처리 컬럼(handled_by·handled_at)은 관리자 기능에서
 * 채운다.
 */
@Entity
@Table(name = "content_report")
public class ContentReport {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Enumerated(EnumType.STRING)
  @Column(name = "target_type", nullable = false, length = 20)
  private ReportTargetType targetType;

  @Column(name = "target_id", nullable = false)
  private Long targetId;

  @Column(name = "reporter_id", nullable = false)
  private Long reporterId;

  @Column(nullable = false, length = 500)
  private String reason;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  private ReportStatus status;

  @Column(name = "handled_by")
  private Long handledBy;

  @Column(name = "handled_at")
  private Instant handledAt;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  protected ContentReport() {}

  public ContentReport(
      ReportTargetType targetType, Long targetId, Long reporterId, String reason, Instant now) {
    this.targetType = targetType;
    this.targetId = targetId;
    this.reporterId = reporterId;
    this.reason = reason;
    this.status = ReportStatus.RECEIVED;
    this.createdAt = now;
    this.updatedAt = now;
  }

  public Long getId() {
    return id;
  }

  public ReportTargetType getTargetType() {
    return targetType;
  }

  public Long getTargetId() {
    return targetId;
  }

  public Long getReporterId() {
    return reporterId;
  }

  public String getReason() {
    return reason;
  }

  public ReportStatus getStatus() {
    return status;
  }

  public Long getHandledBy() {
    return handledBy;
  }

  public Instant getHandledAt() {
    return handledAt;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }
}
