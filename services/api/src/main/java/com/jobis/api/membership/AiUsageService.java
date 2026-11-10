package com.jobis.api.membership;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 등급별 하루 AI 한도를 검사하고 사용량을 센다 (WF-MEM-01, ADR-0149).
 *
 * <p>AI 서비스를 부르기 전에 {@link #acquire}로 오늘 횟수를 1 올린다. 올리는 UPDATE가 {@code request_count < 한도}일
 * 때만 성공하므로 동시에 요청이 몰려도 한도를 넘지 않는다. 결과를 받았거나 모델을 이미 호출한 뒤 실패하면 {@link #complete},
 * 모델에 닿지 못한 실패면 {@link #cancel}로 되돌린다(S15P31B103-344).
 *
 * <p>PLUS 기간 중이면 그 기간의 AI 요청 수(환불 판단용)도 요청을 <b>시작할 때</b> 올리고 실패하면 되돌린다(S15P31B103-344).
 * 결과를 받은 뒤에 올리면 AI 요청이 진행 중인 순간의 환불이 "AI 0회"로 통과할 수 있기 때문이다. 환불은 기간 행을 잠근 채 이 수를
 * 확인하고 기간을 먼저 회수하므로, 회수된 기간에는 더 이상 올리지 않는다. 그 사이 회수됐으면 FREE 한도로 다시 검사한다.
 */
@Service
public class AiUsageService {
  private final JdbcTemplate jdbc;
  private final Clock clock;
  private final MembershipService memberships;

  public AiUsageService(JdbcTemplate jdbc, Clock clock, MembershipService memberships) {
    this.jdbc = jdbc;
    this.clock = clock;
    this.memberships = memberships;
  }

  /** 오늘 횟수를 1 올린다. 한도를 넘으면 올리지 않고 {@link AiDailyLimitExceededException}을 던진다. */
  public Ticket acquire(long memberId, AiTaskType task) {
    Ticket ticket = acquireOnce(memberId, task);
    if (ticket != null) return ticket;
    // 등급을 계산한 뒤 PLUS 기간이 환불로 회수됐다. 바뀐 등급(FREE)으로 한 번 더 검사한다.
    ticket = acquireOnce(memberId, task);
    if (ticket != null) return ticket;
    throw new IllegalStateException("AI 사용량을 기록하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }

  /** 기간 AI 요청 수를 올리지 못했으면(그 사이 회수) 오늘 횟수를 되돌리고 null을 준다. */
  private Ticket acquireOnce(long memberId, AiTaskType task) {
    Instant now = clock.instant();
    MembershipService.Status status = memberships.status(memberId, now);
    LocalDate today = MembershipService.today(now);
    int limit = memberships.limit(status.plan(), task);
    ensureRow(memberId, today, task, now);
    int updated =
        jdbc.update(
            """
            UPDATE ai_usage SET request_count=request_count+1, updated_at=?
            WHERE member_id=? AND usage_date=? AND task_type=? AND request_count<?
            """,
            Timestamp.from(now),
            memberId,
            today,
            task.name(),
            limit);
    if (updated == 0) {
      throw new AiDailyLimitExceededException(
          task, limit, status.plan(), MembershipService.resetsAt(today));
    }
    Long periodId = status.currentPeriod() == null ? null : status.currentPeriod().id();
    Ticket ticket = new Ticket(memberId, today, task, periodId);
    if (periodId != null) {
      int counted =
          jdbc.update(
              """
              UPDATE member_membership SET ai_request_count=ai_request_count+1
              WHERE id=? AND member_id=? AND revoked_at IS NULL
              """,
              periodId,
              memberId);
      if (counted == 0) {
        releaseDaily(ticket);
        return null;
      }
    }
    return ticket;
  }

  /** 결과를 받았거나 모델을 호출한 뒤 실패한 요청. 오늘 횟수와 기간 AI 요청 수는 acquire에서 이미 올렸으므로 그대로 둔다. */
  public void complete(Ticket ticket) {
    // 시작할 때 센 값을 확정한다. 따로 바꿀 것이 없다.
  }

  /** 모델에 닿지 못한 요청. acquire에서 올린 오늘 횟수와 기간 AI 요청 수를 되돌린다. */
  public void cancel(Ticket ticket) {
    if (ticket.periodId() != null) {
      jdbc.update(
          """
          UPDATE member_membership SET ai_request_count=ai_request_count-1
          WHERE id=? AND member_id=? AND ai_request_count>0
          """,
          ticket.periodId(),
          ticket.memberId());
    }
    releaseDaily(ticket);
  }

  private void releaseDaily(Ticket ticket) {
    jdbc.update(
        """
        UPDATE ai_usage SET request_count=request_count-1, updated_at=?
        WHERE member_id=? AND usage_date=? AND task_type=? AND request_count>0
        """,
        Timestamp.from(clock.instant()),
        ticket.memberId(),
        ticket.usageDate(),
        ticket.task().name());
  }

  private void ensureRow(long memberId, LocalDate today, AiTaskType task, Instant now) {
    Integer exists =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM ai_usage WHERE member_id=? AND usage_date=? AND task_type=?",
            Integer.class,
            memberId,
            today,
            task.name());
    if (exists != null && exists > 0) return;
    try {
      jdbc.update(
          """
          INSERT INTO ai_usage(member_id,usage_date,task_type,request_count,created_at,updated_at)
          VALUES(?,?,?,0,?,?)
          """,
          memberId,
          today,
          task.name(),
          Timestamp.from(now),
          Timestamp.from(now));
    } catch (DuplicateKeyException alreadyCreated) {
      // 같은 회원의 동시 요청이 먼저 만들었다. 이어서 UPDATE로 한도를 검사한다.
    }
  }

  /** acquire에서 올린 횟수를 complete·cancel할 때 쓰는 값. 날짜를 들고 있어 자정을 넘겨도 같은 행을 되돌린다. */
  public record Ticket(long memberId, LocalDate usageDate, AiTaskType task, Long periodId) {}
}
