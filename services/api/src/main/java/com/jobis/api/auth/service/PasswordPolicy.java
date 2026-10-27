package com.jobis.api.auth.service;

import com.jobis.api.auth.exception.AuthException;
import java.nio.charset.StandardCharsets;
import org.springframework.http.HttpStatus;

/** 가입·관리자 계정 발급·비밀번호 변경이 같은 비밀번호 규칙을 쓰도록 한곳에 둔다. */
public final class PasswordPolicy {

  private PasswordPolicy() {}

  public static boolean isAcceptable(String password) {
    if (password == null) {
      return false;
    }
    boolean hasLetter =
        password
            .chars()
            .anyMatch(
                value ->
                    (value >= 'A' && value <= 'Z') || (value >= 'a' && value <= 'z'));
    boolean hasDigit = password.chars().anyMatch(Character::isDigit);
    boolean hasSpecial = password.chars().anyMatch(value -> !Character.isLetterOrDigit(value));
    int utf8Bytes = password.getBytes(StandardCharsets.UTF_8).length;
    return password.length() >= 8
        && password.length() <= 64
        && utf8Bytes <= 72
        && hasLetter
        && hasDigit
        && hasSpecial
        && password.chars().noneMatch(Character::isWhitespace);
  }

  public static void validate(String password) {
    if (!isAcceptable(password)) {
      throw new AuthException(
          HttpStatus.BAD_REQUEST,
          "WEAK_PASSWORD",
          "비밀번호는 공백 없이 8~64자이며 영문·숫자·특수문자를 포함해야 합니다.");
    }
  }
}
