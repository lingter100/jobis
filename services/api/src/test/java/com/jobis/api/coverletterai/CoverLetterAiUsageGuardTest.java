package com.jobis.api.coverletterai;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class CoverLetterAiUsageGuardTest {
  @Test
  void allowsOneInFlightAndFiveRequestsPerMinute() {
    var clock = new MutableClock();
    var guard = new CoverLetterAiUsageGuard(clock);

    guard.acquire(1);
    assertThatThrownBy(() -> guard.acquire(1))
        .isInstanceOf(CoverLetterAiException.class)
        .hasMessageContaining("이미");
    guard.release(1);
    for (int index = 1; index < 5; index++) {
      guard.acquire(1);
      guard.release(1);
    }
    assertThatThrownBy(() -> guard.acquire(1))
        .isInstanceOf(CoverLetterAiException.class)
        .hasMessageContaining("요청이 많습니다");

    clock.now = clock.now.plusSeconds(60);
    guard.acquire(1);
    guard.release(1);
  }

  private static final class MutableClock extends Clock {
    private Instant now = Instant.parse("2026-11-03T00:00:00Z");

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
