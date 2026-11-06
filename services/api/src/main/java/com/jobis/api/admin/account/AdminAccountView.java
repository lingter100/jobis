package com.jobis.api.admin.account;

import com.jobis.api.auth.domain.Member;
import java.time.Instant;

/**
 * 관리자 계정 목록 항목. 비밀번호·세션 정보는 담지 않는다.
 *
 * @param status ACTIVE(이용 중) | SUSPENDED(이용 중지) | REVOKED(해지)
 * @param level 권한 단계. 프로필이 없는 계정은 운영자로 본다
 */
public record AdminAccountView(
    Long id,
    String email,
    String nickname,
    String status,
    AdminLevel level,
    String realName,
    String department,
    String workPhone,
    Instant createdAt,
    Instant revokedAt) {

  static AdminAccountView from(Member member, AdminProfile profile) {
    boolean revoked = profile != null && profile.isRevoked();
    return new AdminAccountView(
        member.getId(),
        member.getEmail(),
        member.getNickname(),
        revoked ? "REVOKED" : member.getStatus().name(),
        profile == null ? AdminLevel.OPERATOR : profile.getLevel(),
        profile == null ? null : profile.getRealName(),
        profile == null ? null : profile.getDepartment(),
        profile == null ? null : profile.getWorkPhone(),
        member.getCreatedAt(),
        profile == null ? null : profile.getRevokedAt());
  }
}
