package com.jobis.api.admin.audit;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/**
 * 관리자 행위를 남긴다. 감사 로그는 추가 전용이라 이 서비스에는 INSERT만 두고 수정·삭제 경로를 만들지 않는다 (WF-ADM-01).
 * 호출한 관리 작업과 같은 트랜잭션에 묶어, 작업이 실패하면 기록도 남지 않고 기록이 실패하면 작업도 되돌린다.
 */
@Service
public class AdminAuditService {

  private final JdbcTemplate jdbc;
  private final ObjectMapper objectMapper;
  private final Clock clock;

  public AdminAuditService(JdbcTemplate jdbc, ObjectMapper objectMapper, Clock clock) {
    this.jdbc = jdbc;
    this.objectMapper = objectMapper;
    this.clock = clock;
  }

  /**
   * @param detail 바뀐 공개 필드의 변경 전후 요약. 개인 본문·비밀번호·사이트 세션은 넣지 않는다.
   */
  @Transactional(propagation = Propagation.MANDATORY)
  public void record(
      Long actorMemberId,
      AdminAuditAction action,
      AdminAuditTarget targetType,
      String targetId,
      String reason,
      Map<String, Object> detail) {
    jdbc.update(
        """
        INSERT INTO admin_audit_log
          (actor_member_id, action, target_type, target_id, reason, detail_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        actorMemberId,
        action.name(),
        targetType.name(),
        targetId,
        reason,
        detail == null || detail.isEmpty() ? null : objectMapper.writeValueAsString(detail),
        Timestamp.from(clock.instant()));
  }
}
