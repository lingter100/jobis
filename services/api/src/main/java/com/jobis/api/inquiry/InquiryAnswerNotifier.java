package com.jobis.api.inquiry;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 관리자 답변을 사용자에게 알린다 (WF-SUP-03, WF-NOT). 서비스 알림은 답변과 같은 트랜잭션에 남기고, 안내 메일은 답변이 저장된 뒤에만
 * 보낸다. 알림·메일 모두 답변 본문을 넣지 않는다.
 */
@Component
public class InquiryAnswerNotifier {

  static final String TYPE = "INQUIRY_ANSWERED";
  static final String TITLE = "문의에 답변이 등록되었어요";

  private final JdbcTemplate jdbc;
  private final InquiryAnswerMailer mailer;
  private final Clock clock;

  public InquiryAnswerNotifier(JdbcTemplate jdbc, InquiryAnswerMailer mailer, Clock clock) {
    this.jdbc = jdbc;
    this.mailer = mailer;
    this.clock = clock;
  }

  public void answered(Inquiry inquiry) {
    Instant now = clock.instant();
    jdbc.update(
        """
        INSERT INTO notification
          (id, member_id, notification_type, inquiry_id, title, message, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        UUID.randomUUID().toString(),
        inquiry.getMemberId(),
        TYPE,
        inquiry.getId(),
        TITLE,
        "접수번호 " + inquiry.getInquiryNo() + " 문의의 답변을 확인해 주세요.",
        Timestamp.from(now));

    String email = inquiry.getReplyEmail();
    if (email == null || email.isBlank()) {
      return;
    }
    Runnable send = () -> mailer.sendAnswered(email, inquiry.getInquiryNo(), inquiry.getId());
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              send.run();
            }
          });
    } else {
      send.run();
    }
  }

  /** 보관 기간이 지나 문의를 지울 때 그 문의의 답변 알림도 지운다. */
  public void deleteForInquiries(List<Long> inquiryIds) {
    if (inquiryIds.isEmpty()) return;
    String placeholders = String.join(",", inquiryIds.stream().map(id -> "?").toList());
    jdbc.update(
        "DELETE FROM notification WHERE notification_type = '"
            + TYPE
            + "' AND inquiry_id IN ("
            + placeholders
            + ")",
        inquiryIds.toArray());
  }
}
