package com.jobis.api.common.privacy;

/**
 * 화면에 보이는 이메일을 가린다 (ADR-0087). 아이디 부분은 앞 2글자 뒤를 **로 바꾸고, 2글자 이하면 첫 글자만 남긴다. 도메인은 그대로 둔다.
 * 예: user1@example.com → us**@example.com, ab@example.com → a**@example.com
 */
public final class EmailMasking {

  private EmailMasking() {}

  public static String mask(String email) {
    if (email == null || email.isBlank()) {
      return email;
    }
    int at = email.indexOf('@');
    if (at <= 0) {
      return email.charAt(0) + "**";
    }
    String local = email.substring(0, at);
    String visible = local.length() <= 2 ? local.substring(0, 1) : local.substring(0, 2);
    return visible + "**" + email.substring(at);
  }
}
