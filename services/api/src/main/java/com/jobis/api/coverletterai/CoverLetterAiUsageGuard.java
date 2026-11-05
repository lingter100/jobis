package com.jobis.api.coverletterai;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class CoverLetterAiUsageGuard {
  private static final int MAX_REQUESTS = 5;
  private static final Duration WINDOW = Duration.ofMinutes(1);
  private final Clock clock;
  private final ConcurrentHashMap<Long, State> states = new ConcurrentHashMap<>();

  public CoverLetterAiUsageGuard(Clock clock) {
    this.clock = clock;
  }

  public void acquire(long memberId) {
    var state = states.computeIfAbsent(memberId, ignored -> new State(clock.instant()));
    synchronized (state) {
      Instant now = clock.instant();
      if (!now.isBefore(state.windowStarted.plus(WINDOW))) {
        state.windowStarted = now;
        state.requests = 0;
      }
      if (state.inFlight) {
        throw new CoverLetterAiException(
            HttpStatus.CONFLICT,
            "COVER_LETTER_AI_ALREADY_RUNNING",
            "이미 AI 자소서 요청을 처리하고 있습니다.");
      }
      if (state.requests >= MAX_REQUESTS) throw CoverLetterAiException.rateLimited();
      state.requests++;
      state.inFlight = true;
    }
  }

  public void release(long memberId) {
    var state = states.get(memberId);
    if (state == null) return;
    synchronized (state) {
      state.inFlight = false;
    }
  }

  private static final class State {
    private Instant windowStarted;
    private int requests;
    private boolean inFlight;

    private State(Instant windowStarted) {
      this.windowStarted = windowStarted;
    }
  }
}
