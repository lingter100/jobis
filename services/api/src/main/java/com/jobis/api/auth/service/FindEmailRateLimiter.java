package com.jobis.api.auth.service;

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

/**
 * 아이디 찾기 요청 제한. 이름·휴대폰 번호 조합을 바꿔 가며 계정을 찾아보는 것을 막는다 (ADR-0089). 서버 메모리에만 두므로 재시작하면 초기화된다.
 */
@Component
public class FindEmailRateLimiter {

  static final Duration WINDOW = Duration.ofHours(1);
  static final int IP_LIMIT = 10;
  static final int IDENTITY_LIMIT = 5;
  private static final int MAX_KEYS = 10_000;

  private final SessionTokenService tokenService;
  private final Clock clock;
  private final LinkedHashMap<String, Deque<Instant>> attempts =
      new LinkedHashMap<>(128, 0.75f, true);

  public FindEmailRateLimiter(SessionTokenService tokenService, Clock clock) {
    this.tokenService = tokenService;
    this.clock = clock;
  }

  /** @param identityKey 정규화한 이름과 휴대폰 번호를 이은 값. 해시해서만 보관한다 */
  public synchronized void check(String identityKey, String remoteAddress) {
    Instant now = clock.instant();
    Instant cutoff = now.minus(WINDOW);
    Deque<Instant> identityAttempts =
        activeAttempts("identity:" + tokenService.hash(identityKey), cutoff);
    Deque<Instant> ipAttempts =
        activeAttempts("ip:" + tokenService.hash(normalizeAddress(remoteAddress)), cutoff);

    if (identityAttempts.size() >= IDENTITY_LIMIT || ipAttempts.size() >= IP_LIMIT) {
      throw new AuthException(
          HttpStatus.TOO_MANY_REQUESTS,
          "FIND_EMAIL_RATE_LIMITED",
          "아이디 찾기 요청이 너무 많습니다. 1시간 뒤 다시 시도해 주세요.");
    }

    identityAttempts.addLast(now);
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
