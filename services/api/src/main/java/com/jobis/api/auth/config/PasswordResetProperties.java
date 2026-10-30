package com.jobis.api.auth.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("jobis.auth.password-reset")
public record PasswordResetProperties(
    boolean enabled,
    String webBaseUrl,
    String from,
    String smtpHost,
    int smtpPort,
    String smtpUsername,
    String smtpPassword,
    boolean smtpAuth,
    boolean smtpStartTls,
    Duration tokenDuration,
    Duration rateLimitWindow,
    int emailLimit,
    int ipLimit) {

  public PasswordResetProperties {
    if (webBaseUrl == null || webBaseUrl.isBlank()) webBaseUrl = "http://localhost:3000";
    if (smtpPort < 1 || smtpPort > 65535) smtpPort = 587;
    if (tokenDuration == null || tokenDuration.isNegative() || tokenDuration.isZero()) {
      tokenDuration = Duration.ofMinutes(30);
    }
    if (rateLimitWindow == null || rateLimitWindow.isNegative() || rateLimitWindow.isZero()) {
      rateLimitWindow = Duration.ofHours(1);
    }
    if (emailLimit < 1) emailLimit = 5;
    if (ipLimit < 1) ipLimit = 20;
  }
}
