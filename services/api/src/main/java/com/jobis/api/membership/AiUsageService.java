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
 * 때만 성공하므로 동시에 요청이 몰려도 한도를 넘지 않는다. 결과를 받으면 {@link #complete}, 실패하면 {@link #cancel}로
 * 되돌려 결과를 받은 요청만 사용량으로 남긴다.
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
    return new Ticket(memberId, today, task, periodId);
  }

  /** 결과를 받은 요청. PLUS 기간 중이었으면 그 기간의 AI 요청 수를 올린다(환불 판단용). */
  public void complete(Ticket ticket) {
    if (ticket.periodId() == null) return;
    jdbc.update(
        "UPDATE member_membership SET ai_request_count=ai_request_count+1 WHERE id=? AND member_id=?",
        ticket.periodId(),
        ticket.memberId());
  }

  /** 결과를 받지 못한 요청. acquire에서 올린 횟수를 되돌린다. */
  public void cancel(Ticket ticket) {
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
