package com.jobis.api.admin.account;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.common.privacy.EncryptedStringConverter;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.MapsId;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;

/** 관리자 권한 단계·프로필·해지 상태. 관리자 계정만 1:1로 가진다 (ADR-0090). */
@Entity
@Table(name = "admin_profile")
public class AdminProfile {

  @Id private Long memberId;

  @MapsId
  @OneToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "member_id", nullable = false)
  @OnDelete(action = OnDeleteAction.CASCADE)
  private Member member;

  @Enumerated(EnumType.STRING)
  @Column(name = "admin_level", nullable = false, length = 20)
  private AdminLevel level;

  /** 실명. DB에는 암호문으로 저장한다 (ADR-0163). */
  @Convert(converter = EncryptedStringConverter.class)
  @Column(name = "real_name_enc", length = 400)
  private String realName;

  @Column(length = 100)
  private String department;

  /** 업무 연락처. DB에는 암호문으로 저장한다 (ADR-0163). */
  @Convert(converter = EncryptedStringConverter.class)
  @Column(name = "work_phone_enc", length = 160)
  private String workPhone;

  @Column(name = "revoked_at")
  private Instant revokedAt;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  protected AdminProfile() {}

  public AdminProfile(
      Member member,
      AdminLevel level,
      String realName,
      String department,
      String workPhone,
      Instant now) {
    this.member = member;
    this.level = level;
    this.realName = realName;
    this.department = department;
    this.workPhone = workPhone;
    this.createdAt = now;
    this.updatedAt = now;
  }

  public void changeLevel(AdminLevel level, Instant now) {
    this.level = level;
    this.updatedAt = now;
  }

  public void updateProfile(String realName, String department, String workPhone, Instant now) {
    this.realName = realName;
    this.department = department;
    this.workPhone = workPhone;
    this.updatedAt = now;
  }

  /** 해지는 되돌릴 수 없다. 실명·소속은 감사 로그 식별용으로 남기고 업무 연락처만 지운다. */
  public void revoke(Instant now) {
    this.revokedAt = now;
    this.workPhone = null;
    this.updatedAt = now;
  }

  public boolean isRevoked() {
    return revokedAt != null;
  }

  public boolean isSuper() {
    return level == AdminLevel.SUPER;
  }

  public Long getMemberId() {
    return memberId;
  }

  public Member getMember() {
    return member;
  }

  public AdminLevel getLevel() {
    return level;
  }

  public String getRealName() {
    return realName;
  }

  public String getDepartment() {
    return department;
  }

  public String getWorkPhone() {
    return workPhone;
  }

  public Instant getRevokedAt() {
    return revokedAt;
  }
}
