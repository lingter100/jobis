package com.jobis.api.auth.email;

public interface PasswordResetSender {

  void send(String email, String rawToken);
}
