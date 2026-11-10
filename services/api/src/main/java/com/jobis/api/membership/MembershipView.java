package com.jobis.api.membership;

import java.time.Instant;
import java.util.List;

/** GET /api/v1/membership 응답 (docs/contracts/membership.md). FREE면 plusEndsAt·currentPeriod가 null이다. */
public record MembershipView(
    MembershipPlan plan,
    Instant plusEndsAt,
    CurrentPeriod currentPeriod,
    List<Usage> usage,
    Instant resetsAt) {

  public record CurrentPeriod(long id, String source, Instant startsAt, Instant endsAt) {}

  public record Usage(AiTaskType taskType, int used, int limit) {}
}
