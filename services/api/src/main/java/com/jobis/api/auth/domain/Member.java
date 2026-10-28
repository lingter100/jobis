package com.jobis.api.auth.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "app_member")
public class Member {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false, unique = true, length = 255)
  private String email;

  @Column(nullable = false, unique = true, length = 30)
  private String nickname;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  private MemberRole role;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  private MemberStatus status;

  @Column(name = "terms_agreed_at", nullable = false)
  private Instant termsAgreedAt;

  @Column(name = "privacy_agreed_at", nullable = false)
  private Instant privacyAgreedAt;

  @Column(name = "email_verified_at")
  private Instant emailVerifiedAt;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  @Column(name = "deleted_at")
  private Instant deletedAt;

  protected Member() {}

  public Member(String email, String nickname, Instant agreedAt) {
    this.email = email;
    this.nickname = nickname;
    this.role = MemberRole.USER;
    this.status = MemberStatus.ACTIVE;
    this.termsAgreedAt = agreedAt;
    this.privacyAgreedAt = agreedAt;
    this.createdAt = agreedAt;
    this.updatedAt = agreedAt;
  }

  public Long getId() {
    return id;
  }

  public String getEmail() {
    return email;
  }

  public String getNickname() {
    return nickname;
  }

  public void updateNickname(String nickname, Instant now) {
    this.nickname = nickname;
    this.updatedAt = now;
  }

  public boolean isEmailVerified() {
    return emailVerifiedAt != null;
  }

  public void markEmailVerified(Instant now) {
    if (emailVerifiedAt == null) {
      emailVerifiedAt = now;
      updatedAt = now;
    }
  }

  public void withdraw(Instant now) {
    if (id == null) {
      throw new IllegalStateException("저장되지 않은 회원은 탈퇴 처리할 수 없습니다.");
    }
    email = "withdrawn+" + id + "@deleted.invalid";
    nickname = "탈퇴회원" + id;
    status = MemberStatus.WITHDRAWN;
    deletedAt = now;
    updatedAt = now;
  }

  public MemberRole getRole() {
    return role;
  }

  public MemberStatus getStatus() {
    return status;
  }

  public Instant getDeletedAt() {
    return deletedAt;
  }
}
