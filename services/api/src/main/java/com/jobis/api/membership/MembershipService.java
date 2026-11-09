package com.jobis.api.membership;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 회원의 현재 등급과 오늘 AI 사용량을 계산한다 (WF-MEM-01, ADR-0149). 지금 시각이 회수되지 않은 이용 기간 안이면 PLUS,
 * 아니면 FREE다. 만료 처리 작업 없이 조회할 때마다 계산한다. 사용량 날짜는 한국 시간 자정으로 나눈다.
 */
@Service
public class MembershipService {
  static final ZoneId KOREA = ZoneId.of("Asia/Seoul");

  private final JdbcTemplate jdbc;
  private final Clock clock;
  private final MembershipProperties properties;

  public MembershipService(JdbcTemplate jdbc, Clock clock, MembershipProperties properties) {
    this.jdbc = jdbc;
    this.clock = clock;
    this.properties = properties;
  }

  /** 현재 등급. PLUS면 지금 적용 중인 기간과, 이어 붙인 기간까지 포함한 만료 시각을 준다. */
  public Status status(long memberId) {
    return status(memberId, clock.instant());
  }

  Status status(long memberId, Instant now) {
    List<Period> periods =
        jdbc.query(
            """
            SELECT id, source, starts_at, ends_at FROM member_membership
            WHERE member_id=? AND revoked_at IS NULL AND ends_at>?
            ORDER BY starts_at, id
            """,
            (rs, row) ->
                new Period(
                    rs.getLong("id"),
                    rs.getString("source"),
                    rs.getTimestamp("starts_at").toInstant(),
                    rs.getTimestamp("ends_at").toInstant()),
            memberId,
            Timestamp.from(now));
    Period current = null;
    for (Period period : periods) {
      if (!period.startsAt().isAfter(now)) current = period;
    }
    if (current == null) return new Status(MembershipPlan.FREE, null, null);
    // 이어 붙인 기간은 앞 기간의 만료 시각에 시작한다. 끊긴 기간은 만료 시각에 포함하지 않는다.
    Instant plusEndsAt = current.endsAt();
    for (Period period : periods) {
      if (!period.startsAt().isAfter(plusEndsAt) && period.endsAt().isAfter(plusEndsAt)) {
        plusEndsAt = period.endsAt();
      }
    }
    return new Status(MembershipPlan.PLUS, current, plusEndsAt);
  }

  /** 내 계정 화면용 등급·만료·오늘 사용량. */
  public MembershipView view(long memberId) {
    Instant now = clock.instant();
    Status status = status(memberId, now);
    LocalDate today = today(now);
    List<MembershipView.Usage> usage = new ArrayList<>();
    for (AiTaskType task : AiTaskType.values()) {
      Integer used =
          jdbc.query(
              "SELECT request_count FROM ai_usage WHERE member_id=? AND usage_date=? AND task_type=?",
              rs -> rs.next() ? rs.getInt(1) : 0,
              memberId,
              today,
              task.name());
      usage.add(new MembershipView.Usage(task, used == null ? 0 : used, limit(status.plan(), task)));
    }
    Period current = status.currentPeriod();
    return new MembershipView(
        status.plan(),
        status.plusEndsAt(),
        current == null
            ? null
            : new MembershipView.CurrentPeriod(
                current.id(), current.source(), current.startsAt(), current.endsAt()),
        usage,
        resetsAt(today));
  }

  int limit(MembershipPlan plan, AiTaskType task) {
    return properties.limit(plan, task);
  }

  static LocalDate today(Instant now) {
    return LocalDate.ofInstant(now, KOREA);
  }

  /** 다음 한국 시간 자정. */
  static Instant resetsAt(LocalDate today) {
    return today.plusDays(1).atStartOfDay(KOREA).toInstant();
  }

  public record Status(MembershipPlan plan, Period currentPeriod, Instant plusEndsAt) {}

  public record Period(long id, String source, Instant startsAt, Instant endsAt) {}
}
