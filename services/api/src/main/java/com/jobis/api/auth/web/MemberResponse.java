package com.jobis.api.auth.web;

import com.jobis.api.auth.domain.Member;

/** @param adminLevel 관리자 권한 단계(SUPER | OPERATOR). 일반 회원은 null (ADR-0086) */
public record MemberResponse(
    Long id,
    String email,
    String nickname,
    String role,
    boolean passwordChangeRequired,
    String adminLevel) {

  public static MemberResponse from(Member member, boolean passwordChangeRequired) {
    return from(member, passwordChangeRequired, null);
  }

  public static MemberResponse from(
      Member member, boolean passwordChangeRequired, String adminLevel) {
    return new MemberResponse(
        member.getId(),
        member.getEmail(),
        member.getNickname(),
        member.getRole().name(),
        passwordChangeRequired,
        adminLevel);
  }

  public static MemberResponse from(AuthenticatedMember member) {
    return new MemberResponse(
        member.id(),
        member.email(),
        member.nickname(),
        member.role(),
        member.passwordChangeRequired(),
        member.adminLevel());
  }
}
