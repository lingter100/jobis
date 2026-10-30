package com.jobis.api.auth.service;

import com.jobis.api.auth.config.PasswordResetProperties;
import com.jobis.api.auth.exception.AuthException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class PasswordResetRateLimiter {

  private static final int MAX_KEYS = 10_000;

  private final PasswordResetProperties properties;
  private final SessionTokenService tokenService;
  private final Clock clock;
  private final LinkedHashMap<String, Deque<Instant>> attempts =
      new LinkedHashMap<>(128, 0.75f, true);

  public PasswordResetRateLimiter(
      PasswordResetProperties properties, SessionTokenService tokenService, Clock clock) {
    this.properties = properties;
    this.tokenService = tokenService;
    this.clock = clock;
  }

  public synchronized void check(String normalizedEmail, String remoteAddress) {
    Instant now = clock.instant();
    Instant cutoff = now.minus(properties.rateLimitWindow());
    String emailKey = "email:" + tokenService.hash(normalizedEmail);
    String ipKey = "ip:" + tokenService.hash(normalizeAddress(remoteAddress));
    Deque<Instant> emailAttempts = activeAttempts(emailKey, cutoff);
    Deque<Instant> ipAttempts = activeAttempts(ipKey, cutoff);

    if (emailAttempts.size() >= properties.emailLimit()
        || ipAttempts.size() >= properties.ipLimit()) {
      throw new AuthException(
          HttpStatus.TOO_MANY_REQUESTS,
          "PASSWORD_RESET_RATE_LIMITED",
          "비밀번호 재설정 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
    }

    emailAttempts.addLast(now);
    ipAttempts.addLast(now);
    trimOldestKeys();
  }

  private Deque<Instant> activeAttempts(String key, Instant cutoff) {
    Deque<Instant> values = attempts.computeIfAbsent(key, ignored -> new ArrayDeque<>());
    while (!values.isEmpty() && !values.peekFirst().isAfter(cutoff)) {
      values.removeFirst();
    }
    return values;
  }

  private void trimOldestKeys() {
    Iterator<Map.Entry<String, Deque<Instant>>> iterator = attempts.entrySet().iterator();
    while (attempts.size() > MAX_KEYS && iterator.hasNext()) {
      iterator.next();
      iterator.remove();
    }
  }

  private static String normalizeAddress(String remoteAddress) {
    return remoteAddress == null || remoteAddress.isBlank() ? "unknown" : remoteAddress.trim();
  }
}
