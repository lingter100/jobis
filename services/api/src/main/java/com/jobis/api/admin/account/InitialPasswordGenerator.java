package com.jobis.api.admin.account;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.springframework.stereotype.Component;

/** 발급하는 관리자 계정의 초기 비밀번호를 비밀번호 규칙에 맞게 무작위로 만든다. */
@Component
public class InitialPasswordGenerator {

  private static final String LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  private static final String DIGITS = "23456789";
  private static final String SPECIALS = "!@#$%^&*-_";
  private static final String ALL = LETTERS + DIGITS + SPECIALS;
  private static final int LENGTH = 16;

  private final SecureRandom random = new SecureRandom();

  public String generate() {
    List<Character> chars = new ArrayList<>(LENGTH);
    chars.add(pick(LETTERS));
    chars.add(pick(DIGITS));
    chars.add(pick(SPECIALS));
    while (chars.size() < LENGTH) {
      chars.add(pick(ALL));
    }
    Collections.shuffle(chars, random);
    StringBuilder password = new StringBuilder(LENGTH);
    chars.forEach(password::append);
    return password.toString();
  }

  private char pick(String source) {
    return source.charAt(random.nextInt(source.length()));
  }
}
