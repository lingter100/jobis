package com.jobis.api.auth.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.MapsId;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "member_credential")
public class MemberCredential {

  @Id private Long memberId;

  @MapsId
  @OneToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "member_id", nullable = false)
  private Member member;

  @Column(name = "password_hash", nullable = false, length = 100)
  private String passwordHash;

  @Column(name = "failed_login_attempts", nullable = false)
  private int failedLoginAttempts;

  @Column(name = "locked_until")
  private Instant lockedUntil;

  @Column(name = "password_changed_at", nullable = false)
  private Instant passwordChangedAt;

  @Column(name = "password_change_required", nullable = false)
  private boolean passwordChangeRequired;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  protected MemberCredential() {}

  public MemberCredential(Member member, String passwordHash, Instant now) {
    this(member, passwordHash, false, now);
  }

  /** 발급한 관리자 계정의 초기 비밀번호는 첫 로그인 때 바꾸도록 표시한다. */
  public MemberCredential(
      Member member, String passwordHash, boolean passwordChangeRequired, Instant now) {
    this.member = member;
    this.passwordChangeRequired = passwordChangeRequired;
    this.passwordHash = passwordHash;
    this.failedLoginAttempts = 0;
    this.passwordChangedAt = now;
    this.createdAt = now;
    this.updatedAt = now;
  }

  public String getPasswordHash() {
    return passwordHash;
  }

  public int getFailedLoginAttempts() {
    return failedLoginAttempts;
  }

  public Instant getLockedUntil() {
    return lockedUntil;
  }

  public boolean isPasswordChangeRequired() {
    return passwordChangeRequired;
  }

  public void recordFailure(int maxFailures, Instant now, Instant lockedUntil) {
    failedLoginAttempts += 1;
    if (failedLoginAttempts >= maxFailures) {
      this.lockedUntil = lockedUntil;
    }
    updatedAt = now;
  }

  public void clearFailures(Instant now) {
    failedLoginAttempts = 0;
    lockedUntil = null;
    updatedAt = now;
  }

  /** 비밀번호를 바꾸면 실패 횟수·잠금을 풀고, 발급한 초기 비밀번호의 변경 필요 표시도 지운다. */
  public void changePassword(String passwordHash, Instant now) {
    this.passwordHash = passwordHash;
    this.passwordChangeRequired = false;
    this.failedLoginAttempts = 0;
    this.lockedUntil = null;
    this.passwordChangedAt = now;
    this.updatedAt = now;
  }
}
