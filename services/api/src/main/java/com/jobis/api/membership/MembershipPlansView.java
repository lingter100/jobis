package com.jobis.api.membership;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * GET /api/v1/membership/plans 응답. 값은 서버 설정에서 읽으며 화면은 값을 고정해 두지 않는다.
 *
 * @param paymentAvailable 토스 테스트 키가 설정되어 지금 결제할 수 있는지
 */
public record MembershipPlansView(boolean testPayment, boolean paymentAvailable, List<Plan> plans) {

  public record Plan(
      MembershipPlan plan, int price, Integer periodDays, Map<AiTaskType, Integer> dailyLimits) {}

  static MembershipPlansView of(MembershipProperties properties, boolean paymentAvailable) {
    return new MembershipPlansView(
        true,
        paymentAvailable,
        List.of(
            new Plan(MembershipPlan.FREE, 0, null, limits(properties, MembershipPlan.FREE)),
            new Plan(
                MembershipPlan.PLUS,
                properties.plusPrice(),
                properties.plusPeriodDays(),
                limits(properties, MembershipPlan.PLUS))));
  }

  private static Map<AiTaskType, Integer> limits(MembershipProperties properties, MembershipPlan plan) {
    Map<AiTaskType, Integer> limits = new LinkedHashMap<>();
    for (AiTaskType task : AiTaskType.values()) limits.put(task, properties.limit(plan, task));
    return limits;
  }
}
