package com.jobis.api.auth.domain;

import com.jobis.api.auth.exception.AuthException;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;

/**
 * 아이디 찾기 본인 확인용 이름·휴대폰 번호 (ADR-0089). 휴대폰 번호는 인증하지 않으므로 이 값만으로 계정을 넘기지 않고 가린 이메일만 안내한다.
 *
 * @param realName 앞뒤 공백을 뺀 1~50자
 * @param phoneNumber 숫자만 남긴 국내 휴대폰 번호
 */
public record MemberIdentity(String realName, String phoneNumber) {

  private static final Pattern MOBILE = Pattern.compile("^01[016789]\\d{7,8}$");

  /**
   * 입력값을 정규화한다. 둘 다 비어 있으면 null(입력 안 함)이고, 하나만 있거나 형식이 틀리면 400이다.
   *
   * <p>화면은 둘 다 필수로 받지만, 기존 클라이언트 호환을 위해 API는 생략을 허용한다.
   */
  public static MemberIdentity ofOptional(String realName, String phoneNumber) {
    boolean noName = realName == null || realName.isBlank();
    boolean noPhone = phoneNumber == null || phoneNumber.isBlank();
    if (noName && noPhone) {
      return null;
    }
    if (noName || noPhone) {
      throw invalid("이름과 휴대폰 번호를 함께 입력해 주세요.");
    }
    return of(realName, phoneNumber);
  }

  /** 둘 다 필수인 입력(아이디 찾기·내 계정 수정)을 정규화한다. */
  public static MemberIdentity of(String realName, String phoneNumber) {
    String name = realName == null ? "" : realName.strip();
    if (name.isEmpty() || name.length() > 50) {
      throw invalid("이름은 1자 이상 50자 이하로 입력해 주세요.");
    }
    String phone = normalizePhone(phoneNumber);
    if (!MOBILE.matcher(phone).matches()) {
      throw invalid("휴대폰 번호를 010-1234-5678 형식으로 입력해 주세요.");
    }
    return new MemberIdentity(name, phone);
  }

  /** 하이픈·공백 등 숫자가 아닌 문자를 뺀다. */
  public static String normalizePhone(String phoneNumber) {
    return phoneNumber == null ? "" : phoneNumber.replaceAll("\\D", "");
  }

  private static AuthException invalid(String message) {
    return new AuthException(HttpStatus.BAD_REQUEST, "INVALID_MEMBER_IDENTITY", message);
  }
}
