package com.jobis.api.auth.web;

import java.util.List;

/**
 * 아이디 찾기 결과. 휴대폰 번호를 인증하지 않으므로 가린 이메일만 준다. 일치하는 계정이 없으면 빈 목록이다 (ADR-0089).
 */
public record FindEmailResponse(List<Account> accounts) {

  /** @param loginMethods LOCAL(이메일·비밀번호) | GOOGLE */
  public record Account(String maskedEmail, List<String> loginMethods) {}
}
