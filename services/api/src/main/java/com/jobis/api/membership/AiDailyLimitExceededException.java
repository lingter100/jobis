package com.jobis.api.membership;

import java.time.Instant;

/** 등급별 하루 AI 한도 초과. AI 서비스를 호출하기 전에 던진다 (ADR-0149). */
public class AiDailyLimitExceededException extends RuntimeException {
  private final AiTaskType taskType;
  private final int limit;
  private final MembershipPlan plan;
  private final Instant resetsAt;

  public AiDailyLimitExceededException(
      AiTaskType taskType, int limit, MembershipPlan plan, Instant resetsAt) {
    super(
        "오늘 AI "
            + (taskType == AiTaskType.DRAFT ? "초안" : "첨삭")
            + " 한도 "
            + limit
            + "회를 모두 사용했습니다. 한국 시간 0시에 초기화됩니다.");
    this.taskType = taskType;
    this.limit = limit;
    this.plan = plan;
    this.resetsAt = resetsAt;
  }

  public AiTaskType taskType() {
    return taskType;
  }

  public int limit() {
    return limit;
  }

  public MembershipPlan plan() {
    return plan;
  }

  public Instant resetsAt() {
    return resetsAt;
  }
}
