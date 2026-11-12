package com.jobis.api.membership.admin;

import com.jobis.api.admin.AdminException;
import com.jobis.api.admin.audit.AdminAuditAction;
import com.jobis.api.admin.audit.AdminAuditService;
import com.jobis.api.admin.audit.AdminAuditTarget;
import com.jobis.api.membership.MembershipOrderService;
import com.jobis.api.membership.MembershipService;
import com.jobis.api.membership.admin.AdminMembershipViews.MemberMembership;
import com.jobis.api.membership.admin.AdminMembershipViews.PeriodView;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 관리자의 회원 멤버십 조회와 PLUS 기간 부여·회수 (WF-ADM-12, ADR-0149 결정 8). 최고 관리자와 운영자가 모두 쓴다.
 *
 * <p>부여는 결제 승인과 같은 {@link MembershipService#grantPlus}로 현재 만료 뒤에 이어 붙인다. 회수는 관리자 부여분만 하며 결제한
 * 기간은 환불로만 회수한다. 부여·회수는 같은 트랜잭션에서 감사 로그에 남긴다.
 */
@Service
public class AdminMembershipService {
  private static final int MAX_ROWS = 50;

  private final JdbcTemplate jdbc;
  private final Clock clock;
  private final MembershipService memberships;
  private final MembershipOrderService orders;
  private final AdminAuditService audit;

  public AdminMembershipService(
      JdbcTemplate jdbc,
      Clock clock,
      MembershipService memberships,
      MembershipOrderService orders,
      AdminAuditService audit) {
    this.jdbc = jdbc;
    this.clock = clock;
    this.memberships = memberships;
    this.orders = orders;
    this.audit = audit;
  }

  /** 등급·만료, 이용 기간과 결제 내역(각 최근 50건). */
  @Transactional(readOnly = true)
  public MemberMembership view(long memberId) {
    member(memberId, false);
    Instant now = clock.instant();
    MembershipService.Status status = memberships.status(memberId);
    List<PeriodView> periods =
        jdbc.query(
            SELECT_PERIOD + " WHERE member_id=? ORDER BY starts_at DESC, id DESC LIMIT ?",
            (rs, row) -> period(rs, now),
            memberId,
            MAX_ROWS);
    return new MemberMembership(
        status.plan(),
        status.plusEndsAt(),
        periods,
        orders.list(memberId, 0, MAX_ROWS).items());
  }

  /** 결제 없이 PLUS 기간을 일수로 부여한다. 탈퇴 회원·관리자 계정은 거부한다. */
  @Transactional
  public PeriodView grant(long adminId, long memberId, int days, String reason) {
    MemberRow member = member(memberId, true);
    if ("ADMIN".equals(member.role()) || "WITHDRAWN".equals(member.status())) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST,
          "MEMBERSHIP_GRANT_NOT_ALLOWED",
          "탈퇴한 회원이나 관리자 계정에는 PLUS를 부여할 수 없습니다.");
    }
    Instant now = clock.instant();
    MembershipService.Period granted = memberships.grantPlus(memberId, "ADMIN", null, days, now);
    Map<String, Object> detail = new LinkedHashMap<>();
    detail.put("periodId", granted.id());
    detail.put("days", days);
    detail.put("startsAt", granted.startsAt().toString());
    detail.put("endsAt", granted.endsAt().toString());
    audit.record(
        adminId,
        AdminAuditAction.MEMBERSHIP_GRANT,
        AdminAuditTarget.MEMBER,
        String.valueOf(memberId),
        reason.strip(),
        detail);
    return findPeriod(memberId, granted.id(), now);
  }

  /**
   * 관리자 부여 기간을 회수한다. 결제한 기간·이미 회수한 기간·이미 끝난 기간은 거부한다. 회수 뒤에 남은 시작 전 기간은 앞으로 당긴다.
   */
  @Transactional
  public PeriodView revoke(long adminId, long memberId, long periodId, String reason) {
    member(memberId, true);
    Instant now = clock.instant();
    PeriodView period = findPeriod(memberId, periodId, now);
    if (!"ADMIN".equals(period.source())) {
      throw new AdminException(
          HttpStatus.CONFLICT,
          "MEMBERSHIP_PAYMENT_PERIOD",
          "결제한 이용권은 회수할 수 없습니다. 환불로만 회수됩니다.");
    }
    if (period.revokedAt() != null) {
      throw new AdminException(
          HttpStatus.CONFLICT, "MEMBERSHIP_PERIOD_REVOKED", "이미 회수한 기간입니다.");
    }
    if (!period.endsAt().isAfter(now)) {
      throw new AdminException(
          HttpStatus.CONFLICT, "MEMBERSHIP_PERIOD_ENDED", "이미 끝난 기간은 회수할 수 없습니다.");
    }
    jdbc.update(
        """
        UPDATE member_membership SET revoked_at=?, revoke_reason='ADMIN_REVOKE'
        WHERE id=? AND member_id=? AND revoked_at IS NULL
        """,
        Timestamp.from(now),
        periodId,
        memberId);
    // 회수한 기간 뒤에 이어 붙어 있던 기간(결제분 포함)을 앞으로 당겨 공백 동안 FREE가 되지 않게 한다.
    int pulledForward = memberships.pullForwardScheduledPeriods(memberId, now);
    Map<String, Object> detail = new LinkedHashMap<>();
    detail.put("periodId", periodId);
    detail.put("startsAt", period.startsAt().toString());
    detail.put("endsAt", period.endsAt().toString());
    detail.put("stateBefore", period.state());
    detail.put("pulledForward", pulledForward);
    audit.record(
        adminId,
        AdminAuditAction.MEMBERSHIP_REVOKE,
        AdminAuditTarget.MEMBER,
        String.valueOf(memberId),
        reason.strip(),
        detail);
    return findPeriod(memberId, periodId, now);
  }

  private static final String SELECT_PERIOD =
      """
      SELECT id, source, order_id, starts_at, ends_at, ai_request_count, revoked_at, revoke_reason
      FROM member_membership
      """;

  private PeriodView findPeriod(long memberId, long periodId, Instant now) {
    List<PeriodView> rows =
        jdbc.query(
            SELECT_PERIOD + " WHERE id=? AND member_id=?",
            (rs, row) -> period(rs, now),
            periodId,
            memberId);
    if (rows.isEmpty()) {
      throw new AdminException(
          HttpStatus.NOT_FOUND, "MEMBERSHIP_PERIOD_NOT_FOUND", "이용 기간을 찾을 수 없습니다.");
    }
    return rows.getFirst();
  }

  /** 회원을 확인한다. 기간을 바꿀 때는 회원 행을 잠가 같은 회원의 결제 승인·부여·회수를 차례로 처리한다. */
  private MemberRow member(long memberId, boolean lock) {
    List<MemberRow> rows =
        jdbc.query(
            "SELECT role, status FROM app_member WHERE id=?" + (lock ? " FOR UPDATE" : ""),
            (rs, row) -> new MemberRow(rs.getString("role"), rs.getString("status")),
            memberId);
    if (rows.isEmpty()) {
      throw new AdminException(HttpStatus.NOT_FOUND, "MEMBER_NOT_FOUND", "회원을 찾을 수 없습니다.");
    }
    return rows.getFirst();
  }

  private static PeriodView period(ResultSet rs, Instant now) throws SQLException {
    Instant startsAt = rs.getTimestamp("starts_at").toInstant();
    Instant endsAt = rs.getTimestamp("ends_at").toInstant();
    Timestamp revoked = rs.getTimestamp("revoked_at");
    String state;
    if (revoked != null) state = "REVOKED";
    else if (!endsAt.isAfter(now)) state = "ENDED";
    else if (startsAt.isAfter(now)) state = "SCHEDULED";
    else state = "ACTIVE";
    return new PeriodView(
        rs.getLong("id"),
        rs.getString("source"),
        rs.getString("order_id"),
        startsAt,
        endsAt,
        rs.getInt("ai_request_count"),
        revoked == null ? null : revoked.toInstant(),
        rs.getString("revoke_reason"),
        state);
  }

  private record MemberRow(String role, String status) {}
}
