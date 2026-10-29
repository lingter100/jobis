package com.jobis.api.admin.member;

import com.jobis.api.auth.domain.Member;
import java.time.Instant;

/** 관리자 회원 목록 항목. 개인 이력·자소서·첨부·세션은 담지 않는다 (WF-ADM-08). */
public record AdminMemberView(
    Long id,
    String email,
    String nickname,
    String role,
    String status,
    Instant createdAt,
    Instant suspendedAt,
    String suspendReason) {

  static AdminMemberView from(Member member) {
    return new AdminMemberView(
        member.getId(),
        member.getEmail(),
        member.getNickname(),
        member.getRole().name(),
        member.getStatus().name(),
        member.getCreatedAt(),
        member.getSuspendedAt(),
        member.getSuspendReason());
  }
}
