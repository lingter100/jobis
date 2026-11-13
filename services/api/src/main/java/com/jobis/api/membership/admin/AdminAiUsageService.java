package com.jobis.api.membership.admin;

import com.jobis.api.admin.AdminException;
import com.jobis.api.common.privacy.EmailMasking;
import com.jobis.api.membership.AiTaskType;
import com.jobis.api.membership.admin.AdminMembershipViews.AiUsageItem;
import com.jobis.api.membership.admin.AdminMembershipViews.AiUsagePage;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 회원별·날짜별·작업별 AI 사용량 조회 (WF-ADM-12, SC-33). 날짜는 한국 시간 기준이고 범위는 최대 31일이다. 결과를 받았거나 모델을
 * 호출한 뒤 실패한 요청을 센 {@code ai_usage}(ADR-0157)를 읽으며 요청 본문은 저장하지도 보여 주지도 않는다. 이메일은 가린 값만 준다.
 */
@Service
public class AdminAiUsageService {
  static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
  static final int MAX_DAYS = 31;
  static final int DEFAULT_DAYS = 7;
  private static final int MAX_PAGE_SIZE = 50;

  private final JdbcTemplate jdbc;
  private final Clock clock;

  public AdminAiUsageService(JdbcTemplate jdbc, Clock clock) {
    this.jdbc = jdbc;
    this.clock = clock;
  }

  /**
   * @param from 시작 날짜(포함). 둘 다 비면 오늘부터 6일 전, 하나만 비면 다른 쪽 기준 7일 범위
   * @param to 끝 날짜(포함)
   * @param query 닉네임·이메일 부분 일치(대소문자 무시)
   */
  public AiUsagePage search(
      LocalDate from, LocalDate to, String query, AiTaskType taskType, int page, int size) {
    if (to == null) {
      to = from == null ? LocalDate.now(clock.withZone(KOREA)) : from.plusDays(DEFAULT_DAYS - 1);
    }
    if (from == null) from = to.minusDays(DEFAULT_DAYS - 1);
    if (from.isAfter(to) || ChronoUnit.DAYS.between(from, to) + 1 > MAX_DAYS) {
      throw new AdminException(
          HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "조회 기간은 시작일부터 31일 이내로 정해 주세요.");
    }
    int safePage = Math.min(Math.max(page, 0), 10_000);
    int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);

    StringBuilder sql =
        new StringBuilder(
            """
            SELECT u.member_id, m.email, m.nickname, u.usage_date, u.task_type, u.request_count
            FROM ai_usage u JOIN app_member m ON m.id = u.member_id
            WHERE u.usage_date BETWEEN ? AND ? AND u.request_count > 0
            """);
    List<Object> args = new ArrayList<>(List.of(from, to));
    if (taskType != null) {
      sql.append(" AND u.task_type = ?");
      args.add(taskType.name());
    }
    if (query != null && !query.isBlank()) {
      String pattern = "%" + escapeLike(query.strip().toLowerCase(Locale.ROOT)) + "%";
      sql.append(" AND (LOWER(m.email) LIKE ? OR LOWER(m.nickname) LIKE ?)");
      args.add(pattern);
      args.add(pattern);
    }
    sql.append(
        " ORDER BY u.usage_date DESC, u.request_count DESC, u.member_id, u.task_type LIMIT ? OFFSET ?");
    args.add(safeSize + 1);
    args.add(safePage * safeSize);

    List<AiUsageItem> rows =
        jdbc.query(
            sql.toString(),
            (rs, row) ->
                new AiUsageItem(
                    rs.getLong("member_id"),
                    EmailMasking.mask(rs.getString("email")),
                    rs.getString("nickname"),
                    rs.getObject("usage_date", LocalDate.class),
                    AiTaskType.valueOf(rs.getString("task_type")),
                    rs.getInt("request_count")),
            args.toArray());
    boolean hasNext = rows.size() > safeSize;
    return new AiUsagePage(
        hasNext ? rows.subList(0, safeSize) : rows, from, to, safePage, safeSize, hasNext);
  }

  private static String escapeLike(String value) {
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
  }
}
