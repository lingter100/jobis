package com.jobis.api.admin.member;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/** 회원 제재 기록 한 건 (ADR-0087). 정지 해제는 같은 행에 해제 시각·해제자·사유를 남긴다. */
@Entity
@Table(name = "member_sanction")
public class MemberSanction {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "member_id", nullable = false)
  private Long memberId;

  @Enumerated(EnumType.STRING)
  @Column(name = "sanction_type", nullable = false, length = 20)
  private MemberSanctionType type;

  @Column(nullable = false, length = 500)
  private String reason;

  @Column(name = "started_at", nullable = false)
  private Instant startedAt;

  @Column(name = "ends_at")
  private Instant endsAt;

  @Column(name = "created_by")
  private Long createdBy;

  @Column(name = "released_at")
  private Instant releasedAt;

  @Column(name = "released_by")
  private Long releasedBy;

  @Column(name = "release_reason", length = 500)
  private String releaseReason;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  protected MemberSanction() {}

  public MemberSanction(
      Long memberId, MemberSanctionType type, String reason, Long createdBy, Instant now) {
    this.memberId = memberId;
    this.type = type;
    this.reason = reason;
    this.createdBy = createdBy;
    this.startedAt = now;
    this.endsAt = type.period() == null ? null : now.plus(type.period());
    this.createdAt = now;
  }

  /** @param releasedBy 관리자 해제면 관리자 ID, 기간 만료·새 정지로 대체면 null */
  public void release(Instant now, Long releasedBy, String releaseReason) {
    this.releasedAt = now;
    this.releasedBy = releasedBy;
    this.releaseReason = releaseReason;
  }

  public boolean isActiveSuspension() {
    return type.isSuspension() && releasedAt == null;
  }

  public Long getId() {
    return id;
  }

  public Long getMemberId() {
    return memberId;
  }

  public MemberSanctionType getType() {
    return type;
  }

  public String getReason() {
    return reason;
  }

  public Instant getStartedAt() {
    return startedAt;
  }

  public Instant getEndsAt() {
    return endsAt;
  }

  public Long getCreatedBy() {
    return createdBy;
  }

  public Instant getReleasedAt() {
    return releasedAt;
  }

  public Long getReleasedBy() {
    return releasedBy;
  }

  public String getReleaseReason() {
    return releaseReason;
  }
}
