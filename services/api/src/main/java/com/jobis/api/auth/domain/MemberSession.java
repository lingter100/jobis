package com.jobis.api.auth.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "member_session")
public class MemberSession {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "member_id", nullable = false)
  private Member member;

  @Column(name = "session_token_hash", nullable = false, unique = true, length = 64)
  private String sessionTokenHash;

  @Column(name = "browser_label", length = 100)
  private String browserLabel;

  @Column(name = "expires_at", nullable = false)
  private Instant expiresAt;

  @Column(name = "last_seen_at", nullable = false)
  private Instant lastSeenAt;

  @Column(name = "revoked_at")
  private Instant revokedAt;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  protected MemberSession() {}

  public MemberSession(
      Member member, String sessionTokenHash, String browserLabel, Instant now, Instant expiresAt) {
    this.member = member;
    this.sessionTokenHash = sessionTokenHash;
    this.browserLabel = browserLabel;
    this.expiresAt = expiresAt;
    this.lastSeenAt = now;
    this.createdAt = now;
    this.updatedAt = now;
  }

  public Member getMember() {
    return member;
  }

  public Instant getExpiresAt() {
    return expiresAt;
  }

  public Instant getRevokedAt() {
    return revokedAt;
  }

  public void revoke(Instant now) {
    revokedAt = now;
    updatedAt = now;
  }
}
