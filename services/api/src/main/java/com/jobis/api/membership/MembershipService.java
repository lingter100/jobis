package com.jobis.api.membership;

import java.sql.PreparedStatement;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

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

  /**
   * PLUS 이용 기간을 만든다 (ADR-0149 6·8번). 이미 PLUS면 남은 기간 뒤에 이어 붙인다(시작 = 지금과 현재 만료 중 늦은 시각).
   *
   * <p>호출하는 트랜잭션 안에서 회원 행을 잠가 같은 회원의 결제 승인·관리자 부여가 동시에 와도 기간이 겹치지 않게 한다.
   *
   * @param source PAYMENT(결제) 또는 ADMIN(관리자 부여)
   * @param orderId 결제로 만든 기간의 주문 ID. 관리자 부여는 null
   * @return 만든 기간
   */
  public Period grantPlus(long memberId, String source, String orderId, int days, Instant now) {
    lockMember(memberId);
    Timestamp lastEnd =
        jdbc.queryForObject(
            """
            SELECT MAX(ends_at) FROM member_membership
            WHERE member_id=? AND revoked_at IS NULL AND ends_at>?
            """,
            Timestamp.class,
            memberId,
            Timestamp.from(now));
    Instant startsAt = lastEnd == null ? now : lastEnd.toInstant();
    Instant endsAt = startsAt.plus(Duration.ofDays(days));
    GeneratedKeyHolder keys = new GeneratedKeyHolder();
    jdbc.update(
        connection -> {
          PreparedStatement statement =
              connection.prepareStatement(
                  """
                  INSERT INTO member_membership
                  (member_id, plan, source, order_id, starts_at, ends_at, created_at)
                  VALUES (?, 'PLUS', ?, ?, ?, ?, ?)
                  """,
                  Statement.RETURN_GENERATED_KEYS);
          statement.setLong(1, memberId);
          statement.setString(2, source);
          statement.setString(3, orderId);
          statement.setTimestamp(4, Timestamp.from(startsAt));
          statement.setTimestamp(5, Timestamp.from(endsAt));
          statement.setTimestamp(6, Timestamp.from(now));
          return statement;
        },
        keys);
    // MySQL은 GENERATED_KEY, H2는 id 열 이름으로 돌려준다.
    Map<String, Object> generated = keys.getKeys();
    Object id =
        generated == null
            ? null
            : generated.size() == 1 ? generated.values().iterator().next() : generated.get("id");
    if (!(id instanceof Number number)) {
      throw new IllegalStateException("PLUS 이용 기간 ID를 받지 못했습니다.");
    }
    return new Period(number.longValue(), source, startsAt, endsAt);
  }

  /**
   * 아직 시작하지 않은 PLUS 기간을 앞으로 당겨 공백을 없앤다 (S15P31B103-343). 관리자 부여 기간을 회수하면 그 뒤에 이어 붙어 있던
   * 기간(예: 회수한 부여분 뒤의 결제 기간)이 미래에 남아 그 사이 FREE가 되므로, 지금 적용 중인 기간의 끝(없으면 지금)부터 차례로 다시
   * 잇는다. 각 기간의 길이는 그대로이고 뒤로 미는 일은 없다. 이어 붙이기({@link #grantPlus})가 미래 기간을 항상 앞 기간 끝에 붙이므로
   * 공백은 회수로만 생긴다.
   *
   * @return 옮긴 기간 수
   */
  public int pullForwardScheduledPeriods(long memberId, Instant now) {
    lockMember(memberId);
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
    Instant cursor = now;
    int moved = 0;
    for (Period period : periods) {
      if (period.startsAt().isAfter(cursor)) {
        Duration length = Duration.between(period.startsAt(), period.endsAt());
        Instant endsAt = cursor.plus(length);
        jdbc.update(
            "UPDATE member_membership SET starts_at=?, ends_at=? WHERE id=? AND member_id=?",
            Timestamp.from(cursor),
            Timestamp.from(endsAt),
            period.id(),
            memberId);
        cursor = endsAt;
        moved++;
      } else if (period.endsAt().isAfter(cursor)) {
        cursor = period.endsAt();
      }
    }
    return moved;
  }

  /**
   * 회원 행을 잠근다. 같은 회원의 이용 기간을 바꾸는 작업(결제 승인·관리자 부여·회수)은 먼저 이것을 불러 차례로 처리한다. 이미 잠근
   * 트랜잭션에서 다시 불러도 된다.
   */
  public void lockMember(long memberId) {
    // 이 서비스는 프록시 없이 쓰므로 @Transactional 대신 호출자의 트랜잭션을 확인한다.
    if (!TransactionSynchronizationManager.isActualTransactionActive()) {
      throw new IllegalStateException("이용 기간 변경은 트랜잭션 안에서 호출해야 합니다.");
    }
    jdbc.queryForObject("SELECT id FROM app_member WHERE id=? FOR UPDATE", Long.class, memberId);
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
