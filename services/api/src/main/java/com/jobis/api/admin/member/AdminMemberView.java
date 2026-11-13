package com.jobis.api.admin.member;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.common.privacy.EmailMasking;
import java.time.Instant;

/**
 * 관리자 회원 목록 항목. 이메일은 가린 값만 담고 전체 이메일은 별도 보기 API로 준다. 개인 이력·자소서·첨부·세션은 담지 않는다 (WF-ADM-08,
 * ADR-0087).
 *
 * @param suspendedUntil 정지 종료 시각. 정지 중인데 null이면 영구 정지
 */
public record AdminMemberView(
    Long id,
    String email,
    String nickname,
    String role,
    String status,
    Instant createdAt,
    Instant suspendedAt,
    String suspendReason,
    Instant suspendedUntil) {

  static AdminMemberView from(Member member) {
    return new AdminMemberView(
        member.getId(),
        EmailMasking.mask(member.getEmail()),
        member.getNickname(),
        member.getRole().name(),
        member.getStatus().name(),
        member.getCreatedAt(),
        member.getSuspendedAt(),
        member.getSuspendReason(),
        member.getSuspendedUntil());
  }
}
