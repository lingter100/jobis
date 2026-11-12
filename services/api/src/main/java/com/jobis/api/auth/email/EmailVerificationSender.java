package com.jobis.api.auth.email;

public interface EmailVerificationSender {
  void send(String email, String rawToken);

  default void sendSignup(String email, String rawToken) {
    send(email, rawToken);
  }

  /**
   * 이미 가입된 이메일로 회원가입 인증을 요청했을 때 보내는 안내. 인증 링크를 넣지 않는다. 요청 화면에는 가입 여부를 알리지
   * 않고 메일함 주인에게만 알린다 (ADR-0160).
   */
  void sendAlreadyRegistered(String email);
}
