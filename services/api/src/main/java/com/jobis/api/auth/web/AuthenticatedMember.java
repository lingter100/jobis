package com.jobis.api.auth.web;

/**
 * 세션으로 확인한 로그인 회원.
 *
 * @param adminLevel 관리자 권한 단계(SUPER | OPERATOR). 일반 회원은 null (ADR-0090)
 */
public record AuthenticatedMember(
    Long id,
    String email,
    String nickname,
    String role,
    boolean passwordChangeRequired,
    String adminLevel) {

  public AuthenticatedMember(Long id, String email, String nickname, String role) {
    this(id, email, nickname, role, false, null);
  }

  public boolean isSuperAdmin() {
    return "ADMIN".equals(role) && "SUPER".equals(adminLevel);
  }
}
