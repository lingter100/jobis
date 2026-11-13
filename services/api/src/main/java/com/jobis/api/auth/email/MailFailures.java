package com.jobis.api.auth.email;

import java.util.regex.Pattern;

/**
 * 메일 발송 실패 원인을 서버 로그 한 줄로 만든다. 화면에는 원인을 알리지 않으므로(가입 여부·설정 노출 방지) 로그가 원인을
 * 확인하는 유일한 경로다. 수신 주소가 로그에 남지 않게 이메일 형식의 글자는 가린다.
 */
final class MailFailures {

  private static final Pattern EMAIL =
      Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");
  private static final int MAX_DEPTH = 5;
  private static final int MAX_MESSAGE_LENGTH = 300;

  private MailFailures() {}

  /** 예외와 그 원인을 바깥에서 안쪽 순서로 잇는다. 예: {@code MailSendException: … <- ConnectException: …} */
  static String describe(Throwable failure) {
    StringBuilder description = new StringBuilder();
    Throwable current = failure;
    for (int depth = 0; current != null && depth < MAX_DEPTH; depth++) {
      if (depth > 0) description.append(" <- ");
      description.append(current.getClass().getSimpleName());
      String message = current.getMessage();
      if (message != null && !message.isBlank()) {
        description.append(": ").append(clean(message));
      }
      current = current.getCause() == current ? null : current.getCause();
    }
    return description.toString();
  }

  private static String clean(String message) {
    String oneLine = EMAIL.matcher(message).replaceAll("<이메일>").replaceAll("\\s+", " ").strip();
    return oneLine.length() > MAX_MESSAGE_LENGTH
        ? oneLine.substring(0, MAX_MESSAGE_LENGTH) + "…"
        : oneLine;
  }
}
