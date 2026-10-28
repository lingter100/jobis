package com.jobis.api.auth.web;

public record AuthenticatedMember(
    Long id, String email, String nickname, String role, boolean passwordChangeRequired) {

  public AuthenticatedMember(Long id, String email, String nickname, String role) {
    this(id, email, nickname, role, false);
  }
}
