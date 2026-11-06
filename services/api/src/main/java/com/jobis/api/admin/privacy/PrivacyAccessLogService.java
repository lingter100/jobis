package com.jobis.api.admin.privacy;

import com.jobis.api.admin.privacy.PrivacyAccessLogViews.LogItem;
import com.jobis.api.admin.privacy.PrivacyAccessLogViews.LogPage;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/**
 * 관리자 개인정보 조회 기록(접속기록)을 남기고 점검용으로 조회한다 (「개인정보의 안전성 확보조치 기준」 제8조, ADR-0088). 기록은 추가만 하고
 * 수정·삭제 API를 두지 않는다. 보관 기간(2년)이 지난 기록은 정리 작업만 지운다.
 */
@Service
public class PrivacyAccessLogService {

  static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
  static final int RETENTION_YEARS = 2;
  private static final int MAX_PAGE_SIZE = 100;

  private final JdbcTemplate jdbc;
  private final ObjectMapper objectMapper;
  private final Clock clock;

  public PrivacyAccessLogService(JdbcTemplate jdbc, ObjectMapper objectMapper, Clock clock) {
    this.jdbc = jdbc;
    this.objectMapper = objectMapper;
    this.clock = clock;
  }

  /**
   * 조회 한 번을 기록한다. 조회와 같은 요청에서 부르며, 기록에 실패하면 조회도 실패한다(기록 없이 개인정보가 나가지 않게).
   *
   * @param detail 조회 조건·결과 회원 ID 등. 이메일 원문·문의 본문은 넣지 않는다
   */
  public void record(
      Long adminId,
      PrivacyAccessAction action,
      String targetType,
      Long targetId,
      Map<String, Object> detail,
      String clientIp) {
    jdbc.update(
        """
        INSERT INTO admin_privacy_access_log
          (admin_member_id, action, target_type, target_id, detail_json, client_ip, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        adminId,
        action.name(),
        targetType,
        targetId,
        detail == null || detail.isEmpty() ? null : objectMapper.writeValueAsString(detail),
        clientIp == null ? null : truncate(clientIp, 45),
        Timestamp.from(clock.instant()));
  }

  /**
   * 점검용 조회. 기간은 한국 날짜 기준(끝 날짜 포함)이고 최신순이다.
   *
   * @param from 시작 날짜. null이면 제한 없음
   * @param to 끝 날짜(포함). null이면 제한 없음
   */
  public LogPage search(
      LocalDate from,
      LocalDate to,
      Long adminId,
      PrivacyAccessAction action,
      int page,
      int size) {
    int safePage = Math.max(page, 0);
    int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
    StringBuilder where = new StringBuilder(" WHERE 1 = 1");
    List<Object> args = new ArrayList<>();
    if (from != null) {
      where.append(" AND l.created_at >= ?");
      args.add(Timestamp.from(from.atStartOfDay(KOREA).toInstant()));
    }
    if (to != null) {
      where.append(" AND l.created_at < ?");
      args.add(Timestamp.from(to.plusDays(1).atStartOfDay(KOREA).toInstant()));
    }
    if (adminId != null) {
      where.append(" AND l.admin_member_id = ?");
      args.add(adminId);
    }
    if (action != null) {
      where.append(" AND l.action = ?");
      args.add(action.name());
    }
    args.add(safeSize + 1);
    args.add(safePage * safeSize);
    List<LogItem> rows =
        jdbc.query(
            "SELECT l.id, l.created_at, l.admin_member_id, m.nickname, l.action, l.target_type,"
                + " l.target_id, l.detail_json, l.client_ip FROM admin_privacy_access_log l"
                + " LEFT JOIN app_member m ON m.id = l.admin_member_id"
                + where
                + " ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?",
            (rs, row) ->
                new LogItem(
                    rs.getLong("id"),
                    rs.getTimestamp("created_at").toInstant(),
                    rs.getLong("admin_member_id"),
                    rs.getString("nickname"),
                    PrivacyAccessAction.valueOf(rs.getString("action")),
                    rs.getString("target_type"),
                    rs.getObject("target_id") == null ? null : rs.getLong("target_id"),
                    rs.getString("detail_json"),
                    rs.getString("client_ip")),
            args.toArray());
    boolean hasNext = rows.size() > safeSize;
    return new LogPage(
        hasNext ? rows.subList(0, safeSize) : rows, safePage, safeSize, hasNext);
  }

  /** 보관 기간(2년)이 지난 기록을 지운다. 기준 시각을 받아 테스트에서 경계를 확인할 수 있게 한다. */
  public int purgeExpired(Instant now) {
    Instant before = now.atZone(KOREA).minusYears(RETENTION_YEARS).toInstant();
    return jdbc.update(
        "DELETE FROM admin_privacy_access_log WHERE created_at < ?", Timestamp.from(before));
  }

  private static String truncate(String value, int max) {
    return value.length() <= max ? value : value.substring(0, max);
  }
}
