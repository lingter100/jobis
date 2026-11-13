package com.jobis.api.membership.admin;

import com.jobis.api.membership.AiTaskType;
import com.jobis.api.membership.MembershipOrderView;
import com.jobis.api.membership.MembershipPlan;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** 관리자 멤버십·AI 사용량 응답 (docs/contracts/membership.md 관리자 API). 요청 본문·개인 이력은 담지 않는다. */
public final class AdminMembershipViews {
  private AdminMembershipViews() {}

  /** GET /admin/members/{memberId}/membership. 기간·주문은 최근 50건이다. */
  public record MemberMembership(
      MembershipPlan plan,
      Instant plusEndsAt,
      List<PeriodView> periods,
      List<MembershipOrderView> orders) {}

  /**
   * PLUS 이용 기간 한 건.
   *
   * @param source PAYMENT(결제) | ADMIN(관리자 부여)
   * @param state 조회 시각 기준 ACTIVE(적용 중) | SCHEDULED(시작 전) | ENDED(끝남) | REVOKED(회수됨)
   * @param revokeReason REFUND | ADMIN_REVOKE. 회수되지 않았으면 null
   */
  public record PeriodView(
      long id,
      String source,
      String orderId,
      Instant startsAt,
      Instant endsAt,
      int aiRequestCount,
      Instant revokedAt,
      String revokeReason,
      String state) {}

  /** GET /admin/ai-usage 한 행. 이메일은 가린 값만 준다. */
  public record AiUsageItem(
      long memberId,
      String maskedEmail,
      String nickname,
      LocalDate usageDate,
      AiTaskType taskType,
      int requestCount) {}

  public record AiUsagePage(
      List<AiUsageItem> items, LocalDate from, LocalDate to, int page, int size, boolean hasNext) {}
}
