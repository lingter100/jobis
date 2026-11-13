package com.jobis.api.auth.service;

import com.jobis.api.auth.config.AuthProperties;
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

/**
 * 접속 주소 기준 로그인 실패 제한 (ADR-0164). 한 주소에서 이메일을 바꿔 가며 비밀번호를 넣어 보는 것을 막는다.
 *
 * <p>여러 사람이 한 주소를 함께 쓰는 곳을 고려해 성공한 로그인은 세지 않고 실패만 센다. 주소는 해시한 값만 서버 메모리에 두며
 * 재시작하면 초기화된다.
 */
@Component
public class LoginRateLimiter {

  private static final int MAX_KEYS = 10_000;

  private final AuthProperties properties;
  private final SessionTokenService tokenService;
  private final Clock clock;
  private final LinkedHashMap<String, Deque<Instant>> failures =
      new LinkedHashMap<>(128, 0.75f, true);

  public LoginRateLimiter(
      AuthProperties properties, SessionTokenService tokenService, Clock clock) {
    this.properties = properties;
    this.tokenService = tokenService;
    this.clock = clock;
  }

  /** 이 주소의 최근 실패가 한도에 닿았으면 비밀번호를 확인하기 전에 거절한다. */
  public synchronized void ensureAllowed(String remoteAddress) {
    String key = key(remoteAddress);
    Deque<Instant> values = failures.get(key);
    if (values == null) {
      return;
    }
    removeExpired(values, clock.instant());
    if (values.isEmpty()) {
      failures.remove(key);
      return;
    }
    if (values.size() >= properties.loginIpMaxFailures()) {
      throw new AuthException(
          HttpStatus.TOO_MANY_REQUESTS,
          "LOGIN_RATE_LIMITED",
          "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.");
    }
  }

  /** 로그인 실패 한 번을 이 주소에 기록한다. */
  public synchronized void recordFailure(String remoteAddress) {
    Instant now = clock.instant();
    Deque<Instant> values =
        failures.computeIfAbsent(key(remoteAddress), ignored -> new ArrayDeque<>());
    removeExpired(values, now);
    values.addLast(now);
    trimOldestKeys();
  }

  private void removeExpired(Deque<Instant> values, Instant now) {
    Instant cutoff = now.minus(properties.loginIpFailureWindow());
    while (!values.isEmpty() && !values.peekFirst().isAfter(cutoff)) {
      values.removeFirst();
    }
  }

  private void trimOldestKeys() {
    Iterator<Map.Entry<String, Deque<Instant>>> iterator = failures.entrySet().iterator();
    while (failures.size() > MAX_KEYS && iterator.hasNext()) {
      iterator.next();
      iterator.remove();
    }
  }

  private String key(String remoteAddress) {
    String address =
        remoteAddress == null || remoteAddress.isBlank() ? "unknown" : remoteAddress.trim();
    return tokenService.hash(address);
  }
}
