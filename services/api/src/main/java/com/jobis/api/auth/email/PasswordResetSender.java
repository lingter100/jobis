package com.jobis.api.auth.email;

public interface PasswordResetSender {

  void send(String email, String rawToken);

  /**
   * 메일을 보낼 수 있는 설정인지. 아니면 재설정 요청을 계정 조회 전에 모두 같은 응답으로 거절해, 오지 않을 메일을 기다리게
   * 하지 않는다.
   */
  default boolean available() {
    return true;
  }
}
