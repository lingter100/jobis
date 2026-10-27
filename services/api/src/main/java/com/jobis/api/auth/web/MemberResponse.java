package com.jobis.api.auth.web;

import com.jobis.api.auth.domain.Member;

public record MemberResponse(
    Long id, String email, String nickname, String role, boolean passwordChangeRequired) {

  public static MemberResponse from(Member member, boolean passwordChangeRequired) {
    return new MemberResponse(
        member.getId(),
        member.getEmail(),
        member.getNickname(),
        member.getRole().name(),
        passwordChangeRequired);
  }

  public static MemberResponse from(AuthenticatedMember member) {
    return new MemberResponse(
        member.id(),
        member.email(),
        member.nickname(),
        member.role(),
        member.passwordChangeRequired());
  }
}
