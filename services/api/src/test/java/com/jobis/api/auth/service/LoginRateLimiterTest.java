package com.jobis.api.auth.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.exception.AuthException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/** 접속 주소 기준 로그인 실패 제한 (ADR-0164). */
class LoginRateLimiterTest {

  private static final String ADDRESS = "203.0.113.10";

  private final MutableClock clock = new MutableClock(Instant.parse("2026-11-12T00:00:00Z"));
  private final LoginRateLimiter limiter =
      new LoginRateLimiter(properties(3, Duration.ofMinutes(15)), new SessionTokenService(), clock);

  @Test
  void allowsUntilFailuresReachTheLimit() {
    limiter.recordFailure(ADDRESS);
    limiter.recordFailure(ADDRESS);

    assertThatCode(() -> limiter.ensureAllowed(ADDRESS)).doesNotThrowAnyException();
  }

  @Test
  void rejectsWhenFailuresReachTheLimit() {
    recordFailures(ADDRESS, 3);

    assertThatThrownBy(() -> limiter.ensureAllowed(ADDRESS))
        .isInstanceOfSatisfying(
            AuthException.class,
            exception -> {
              assertThat(exception.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
              assertThat(exception.getCode()).isEqualTo("LOGIN_RATE_LIMITED");
            });
  }

  @Test
  void countsEachAddressSeparately() {
    recordFailures(ADDRESS, 3);

    assertThatCode(() -> limiter.ensureAllowed("203.0.113.11")).doesNotThrowAnyException();
  }

  @Test
  void allowsAgainAfterTheWindowPasses() {
    recordFailures(ADDRESS, 3);

    clock.advance(Duration.ofMinutes(15));

    assertThatCode(() -> limiter.ensureAllowed(ADDRESS)).doesNotThrowAnyException();
  }

  @Test
  void onlyFailuresInsideTheWindowCount() {
    recordFailures(ADDRESS, 2);
    clock.advance(Duration.ofMinutes(10));
    limiter.recordFailure(ADDRESS);
    assertThatThrownBy(() -> limiter.ensureAllowed(ADDRESS)).isInstanceOf(AuthException.class);

    // 앞의 두 번이 창 밖으로 나가면 한 번만 남는다.
    clock.advance(Duration.ofMinutes(5));

    assertThatCode(() -> limiter.ensureAllowed(ADDRESS)).doesNotThrowAnyException();
  }

  @Test
  void treatsMissingAddressAsOneSharedKey() {
    limiter.recordFailure(null);
    limiter.recordFailure(" ");
    limiter.recordFailure("");

    assertThatThrownBy(() -> limiter.ensureAllowed(null)).isInstanceOf(AuthException.class);
  }

  private void recordFailures(String address, int count) {
    for (int index = 0; index < count; index += 1) {
      limiter.recordFailure(address);
    }
  }

  private static AuthProperties properties(int ipMaxFailures, Duration ipFailureWindow) {
    return new AuthProperties(
        "JOBIS_SESSION",
        "XSRF-TOKEN",
        Duration.ofDays(7),
        false,
        "Lax",
        List.of("http://localhost:3000"),
        5,
        Duration.ofMinutes(15),
        ipMaxFailures,
        ipFailureWindow);
  }

  private static final class MutableClock extends Clock {

    private Instant now;

    private MutableClock(Instant now) {
      this.now = now;
    }

    private void advance(Duration duration) {
      now = now.plus(duration);
    }

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return now;
    }
  }
}
