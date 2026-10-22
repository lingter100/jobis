package com.jobis.api.auth.config;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("jobis.auth")
public record AuthProperties(
    String sessionCookieName,
    String csrfCookieName,
    Duration sessionDuration,
    boolean cookieSecure,
    String cookieSameSite,
    List<String> allowedOrigins,
    int loginMaxFailures,
    Duration loginLockDuration) {

  public AuthProperties {
    if (sessionCookieName == null || sessionCookieName.isBlank()) {
      sessionCookieName = "JOBIS_SESSION";
    }
    if (csrfCookieName == null || csrfCookieName.isBlank()) {
      csrfCookieName = "XSRF-TOKEN";
    }
    if (sessionDuration == null || sessionDuration.isNegative() || sessionDuration.isZero()) {
      sessionDuration = Duration.ofDays(7);
    }
    if (cookieSameSite == null || cookieSameSite.isBlank()) {
      cookieSameSite = "Lax";
    }
    if (allowedOrigins == null || allowedOrigins.isEmpty()) {
      allowedOrigins = List.of("http://localhost:3000");
    }
    if (loginMaxFailures < 1) {
      loginMaxFailures = 5;
    }
    if (loginLockDuration == null || loginLockDuration.isNegative() || loginLockDuration.isZero()) {
      loginLockDuration = Duration.ofMinutes(15);
    }
  }
}
