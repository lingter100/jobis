package com.jobis.api.auth.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("jobis.auth.email-verification")
public record EmailVerificationProperties(
    boolean enabled,
    boolean signupRequired,
    String webBaseUrl,
    String from,
    String smtpHost,
    int smtpPort,
    String smtpUsername,
    String smtpPassword,
    boolean smtpAuth,
    boolean smtpStartTls,
    Duration tokenDuration,
    Duration resendCooldown,
    int hourlyLimit,
    int signupIpHourlyLimit) {

  public EmailVerificationProperties {
    if (webBaseUrl == null || webBaseUrl.isBlank()) webBaseUrl = "http://localhost:3000";
    if (smtpPort < 1 || smtpPort > 65535) smtpPort = 587;
    if (tokenDuration == null || tokenDuration.isNegative() || tokenDuration.isZero()) {
      tokenDuration = Duration.ofMinutes(30);
    }
    if (resendCooldown == null || resendCooldown.isNegative() || resendCooldown.isZero()) {
      resendCooldown = Duration.ofMinutes(1);
    }
    if (hourlyLimit < 1) hourlyLimit = 5;
    if (signupIpHourlyLimit < 1) signupIpHourlyLimit = 20;
  }
}
