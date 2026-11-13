package com.jobis.api.auth.domain;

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

  /**
   * 실명. 아이디 찾기 본인 확인용이며 기존·Google 회원은 비어 있을 수 있다 (ADR-0089). DB에는 암호문으로 저장한다
   * (ADR-0163).
   */
  @Convert(converter = EncryptedStringConverter.class)
  @Column(name = "real_name_enc", length = 400)
  private String realName;

  /** 휴대폰 번호. 숫자만 남긴 인증하지 않은 값이다 (ADR-0089). DB에는 암호문으로 저장한다 (ADR-0163). */
  @Convert(converter = EncryptedStringConverter.class)
  @Column(name = "phone_number_enc", length = 160)
  private String phoneNumber;

  /** 휴대폰 번호의 검색용 해시. 암호문으로는 검색할 수 없어 아이디 찾기가 이 값으로 찾는다 (ADR-0163). */
  @Column(name = "phone_number_hash", length = 73)
  private String phoneNumberHash;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  private MemberRole role;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  private MemberStatus status;

  @Column(name = "suspended_at")
  private Instant suspendedAt;

  @Column(name = "suspend_reason", length = 500)
  private String suspendReason;

  /** 정지 종료 시각. 정지 상태에서 null이면 영구 정지다 (ADR-0087). */
  @Column(name = "suspended_until")
  private Instant suspendedUntil;

  /** 발급한 관리자 계정은 서비스 이용자가 아니라 동의 시각이 없다 (ADR-0072). */
  @Column(name = "terms_agreed_at")
  private Instant termsAgreedAt;

  @Column(name = "privacy_agreed_at")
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

  /** 관리자 계정은 가입이 아니라 발급으로만 만든다. 일반 회원을 승격하지 않는다. */
  public static Member issueAdmin(String email, String nickname, Instant now) {
    Member member = new Member();
    member.email = email;
    member.nickname = nickname;
    member.role = MemberRole.ADMIN;
    member.status = MemberStatus.ACTIVE;
    member.createdAt = now;
    member.updatedAt = now;
    return member;
  }

  /** 기한 없이 정지한다. 관리자 계정의 이용 중지·해지도 이것을 쓴다. */
  public void suspend(String reason, Instant now) {
    suspend(reason, null, now);
  }

  /** @param until 정지 종료 시각. null이면 영구 정지 */
  public void suspend(String reason, Instant until, Instant now) {
    this.status = MemberStatus.SUSPENDED;
    this.suspendedAt = now;
    this.suspendReason = reason;
    this.suspendedUntil = until;
    this.updatedAt = now;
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

  public String getRealName() {
    return realName;
  }

  public String getPhoneNumber() {
    return phoneNumber;
  }

  /**
   * 이름·휴대폰 번호는 함께 저장하거나 함께 비운다. 값 검증은 {@link MemberIdentity}가 한다.
   *
   * @param phoneNumberHash 휴대폰 번호의 검색용 해시 ({@code PersonalDataCipher.phoneHash}). 번호를 비우면 함께
   *     비운다
   */
  public void updateIdentity(MemberIdentity identity, String phoneNumberHash, Instant now) {
    this.realName = identity == null ? null : identity.realName();
    this.phoneNumber = identity == null ? null : identity.phoneNumber();
    this.phoneNumberHash = identity == null ? null : phoneNumberHash;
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
    realName = null;
    phoneNumber = null;
    phoneNumberHash = null;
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

  public Instant getCreatedAt() {
    return createdAt;
  }

  /** 정지 해제. 정지 시각·사유는 DB 제약상 상태와 함께 비운다. */
  public void unsuspend(Instant now) {
    this.status = MemberStatus.ACTIVE;
    this.suspendedAt = null;
    this.suspendReason = null;
    this.suspendedUntil = null;
    this.updatedAt = now;
  }

  public Instant getSuspendedAt() {
    return suspendedAt;
  }

  public String getSuspendReason() {
    return suspendReason;
  }

  public Instant getSuspendedUntil() {
    return suspendedUntil;
  }

  public boolean isAdmin() {
    return role == MemberRole.ADMIN;
  }
}
