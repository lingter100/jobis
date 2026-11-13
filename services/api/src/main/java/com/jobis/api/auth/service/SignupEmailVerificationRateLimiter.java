package com.jobis.api.auth.service;

import com.jobis.api.auth.config.EmailVerificationProperties;
import com.jobis.api.auth.exception.AuthException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class SignupEmailVerificationRateLimiter {

  private static final int MAX_KEYS = 10_000;

  private final EmailVerificationProperties properties;
  private final SessionTokenService tokenService;
  private final Clock clock;
  private final LinkedHashMap<String, Deque<Instant>> attempts =
      new LinkedHashMap<>(128, 0.75f, true);

  public SignupEmailVerificationRateLimiter(
      EmailVerificationProperties properties, SessionTokenService tokenService, Clock clock) {
    this.properties = properties;
    this.tokenService = tokenService;
    this.clock = clock;
  }

  public synchronized void check(String normalizedEmail, String remoteAddress) {
    Instant now = clock.instant();
    Instant cutoff = now.minus(Duration.ofHours(1));
    String emailKey = "email:" + tokenService.hash(normalizedEmail);
    String ipKey = "ip:" + tokenService.hash(normalizeAddress(remoteAddress));
    Deque<Instant> emailAttempts = activeAttempts(emailKey, cutoff);
    Deque<Instant> ipAttempts = activeAttempts(ipKey, cutoff);

    if (!emailAttempts.isEmpty()
        && emailAttempts.peekLast().plus(properties.resendCooldown()).isAfter(now)) {
      throw new AuthException(
          HttpStatus.TOO_MANY_REQUESTS,
          "SIGNUP_EMAIL_VERIFICATION_COOLDOWN",
          "인증 메일은 잠시 뒤 다시 요청할 수 있습니다.");
    }
    if (emailAttempts.size() >= properties.hourlyLimit()
        || ipAttempts.size() >= properties.signupIpHourlyLimit()) {
      throw new AuthException(
          HttpStatus.TOO_MANY_REQUESTS,
          "SIGNUP_EMAIL_VERIFICATION_RATE_LIMITED",
          "회원가입 이메일 인증 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
    }

    emailAttempts.addLast(now);
    ipAttempts.addLast(now);
    trimOldestKeys();
  }

  /**
   * 메일을 보내지 못한 요청을 이메일 기준 기록에서 뺀다. 같은 이메일은 재요청 대기 중에 다시 통과하지 못하므로 마지막
   * 기록이 곧 방금 실패한 요청이다. 접속 주소 기준 기록은 남긴다.
   */
  public synchronized void releaseEmailAttempt(String normalizedEmail) {
    String emailKey = "email:" + tokenService.hash(normalizedEmail);
    Deque<Instant> emailAttempts = attempts.get(emailKey);
    if (emailAttempts == null) return;
    emailAttempts.pollLast();
    if (emailAttempts.isEmpty()) attempts.remove(emailKey);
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
