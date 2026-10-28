package com.jobis.api.auth.email;

public interface EmailVerificationSender {
  void send(String email, String rawToken);
}
