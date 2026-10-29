package com.jobis.api.auth.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

@Entity
@Table(
    name = "member_oauth_identity",
    uniqueConstraints = {
      @UniqueConstraint(
          name = "uk_member_oauth_provider_subject",
          columnNames = {"provider", "provider_subject"}),
      @UniqueConstraint(
          name = "uk_member_oauth_member_provider",
          columnNames = {"member_id", "provider"})
    })
public class MemberOAuthIdentity {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "member_id", nullable = false)
  private Member member;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  private OAuthProvider provider;

  @Column(name = "provider_subject", nullable = false, length = 255)
  private String providerSubject;

  @Column(name = "provider_email", nullable = false, length = 255)
  private String providerEmail;

  @Column(name = "email_verified", nullable = false)
  private boolean emailVerified;

  @Column(name = "last_login_at", nullable = false)
  private Instant lastLoginAt;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  protected MemberOAuthIdentity() {}

  public MemberOAuthIdentity(
      Member member,
      OAuthProvider provider,
      String providerSubject,
      String providerEmail,
      Instant now) {
    this.member = member;
    this.provider = provider;
    this.providerSubject = providerSubject;
    this.providerEmail = providerEmail;
    this.emailVerified = true;
    this.lastLoginAt = now;
    this.createdAt = now;
    this.updatedAt = now;
  }

  public Member getMember() {
    return member;
  }

  public String getProviderSubject() {
    return providerSubject;
  }

  public String getProviderEmail() {
    return providerEmail;
  }

  public boolean isEmailVerified() {
    return emailVerified;
  }

  public void recordLogin(String email, Instant now) {
    this.providerEmail = email;
    this.emailVerified = true;
    this.lastLoginAt = now;
    this.updatedAt = now;
  }
}
