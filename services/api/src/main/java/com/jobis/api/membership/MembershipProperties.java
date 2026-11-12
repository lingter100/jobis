package com.jobis.api.membership;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 등급별 하루 AI 한도와 PLUS 이용권 가격·기간 (ADR-0149). 값은 환경 변수로 바꿀 수 있고, 비어 있으면 초기값을 쓴다.
 *
 * @param aiDailyLimitEnabled 자소서 AI 요청에 하루 한도를 적용할지. 운영 기본값은 true다
 * @param free FREE 한도. 초기값 초안 3·첨삭 5
 * @param plus PLUS 한도. 초기값 초안 30·첨삭 50
 * @param plusPrice PLUS 이용권 금액(원). 초기값 4,900. 주문 생성 때 서버가 이 값으로 금액을 정한다
 * @param plusPeriodDays PLUS 이용권 기간(일). 초기값 30
 */
@ConfigurationProperties("jobis.membership")
public record MembershipProperties(
    boolean aiDailyLimitEnabled,
    DailyLimits free,
    DailyLimits plus,
    Integer plusPrice,
    Integer plusPeriodDays) {

  public MembershipProperties {
    free = free == null ? new DailyLimits(3, 5) : free;
    plus = plus == null ? new DailyLimits(30, 50) : plus;
    plusPrice = plusPrice == null ? 4900 : plusPrice;
    plusPeriodDays = plusPeriodDays == null ? 30 : plusPeriodDays;
    if (plusPrice <= 0 || plusPeriodDays <= 0 || plusPeriodDays > 366) {
      throw new IllegalArgumentException("PLUS 이용권 금액은 0보다 크고, 기간은 1~366일이어야 합니다.");
    }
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
