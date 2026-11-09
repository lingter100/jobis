package com.jobis.api.membership;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 등급별 하루 AI 한도 (ADR-0149). 값은 환경 변수로 바꿀 수 있고, 비어 있으면 초기값을 쓴다.
 *
 * @param aiDailyLimitEnabled 자소서 AI 요청에 하루 한도를 적용할지. 운영 기본값은 true다
 * @param free FREE 한도. 초기값 초안 3·첨삭 5
 * @param plus PLUS 한도. 초기값 초안 30·첨삭 50
 */
@ConfigurationProperties("jobis.membership")
public record MembershipProperties(boolean aiDailyLimitEnabled, DailyLimits free, DailyLimits plus) {

  public MembershipProperties {
    free = free == null ? new DailyLimits(3, 5) : free;
    plus = plus == null ? new DailyLimits(30, 50) : plus;
  }

  /** 등급과 작업의 하루 한도. */
  public int limit(MembershipPlan plan, AiTaskType task) {
    DailyLimits limits = plan == MembershipPlan.PLUS ? plus : free;
    return task == AiTaskType.DRAFT ? limits.draft() : limits.revision();
  }

  public record DailyLimits(int draft, int revision) {
    public DailyLimits {
      if (draft < 0 || revision < 0) {
        throw new IllegalArgumentException("멤버십 하루 AI 한도는 0 이상이어야 합니다.");
      }
    }
  }
}
