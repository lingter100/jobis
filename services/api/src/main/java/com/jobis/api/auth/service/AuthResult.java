package com.jobis.api.auth.service;

import com.jobis.api.auth.domain.Member;

public record AuthResult(Member member, String sessionToken, boolean passwordChangeRequired) {

  public AuthResult(Member member, String sessionToken) {
    this(member, sessionToken, false);
  }
}
