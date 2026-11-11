package com.jobis.api.notification;

import com.jobis.api.posting.PostingCatalog;
import com.jobis.api.posting.PostingCatalogUnavailableException;
import com.jobis.api.posting.PostingSummary;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class NotificationService {
  private static final String TYPE = "FAVORITE_DEADLINE";
  private static final DateTimeFormatter DEADLINE_FORMAT =
      DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZoneId.of("Asia/Seoul"));

  private final JdbcTemplate jdbc;
  private final Clock clock;
  private final PostingCatalog catalog;
  private final Duration warningWindow;

  public NotificationService(
      JdbcTemplate jdbc,
      Clock clock,
      PostingCatalog catalog,
      @Value("${NOTIFICATION_WARNING_HOURS:72}") long warningHours) {
    if (warningHours < 1 || warningHours > 720) {
      throw new IllegalArgumentException("NOTIFICATION_WARNING_HOURS는 1~720이어야 합니다.");
    }
    this.jdbc = jdbc;
    this.clock = clock;
    this.catalog = catalog;
    this.warningWindow = Duration.ofHours(warningHours);
  }

  public NotificationPage list(long memberId, int limit, int offset) {
    if (limit < 1 || limit > 100 || offset < 0) {
      throw new NotificationException(
          HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "알림 조회 범위를 확인해 주세요.");
    }
    CatalogState current = currentCatalog();
    if (current.available()) generate(memberId, current.postings());
    var items =
        jdbc.query(
            """
            SELECT id, notification_type, title, message, created_at, read_at, posting_id, inquiry_id, post_id
            FROM notification WHERE member_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?
            """,
            (rs, row) ->
                new NotificationView(
                    rs.getString("id"),
                    rs.getString("notification_type"),
                    rs.getString("title"),
                    rs.getString("message"),
                    rs.getTimestamp("created_at").toInstant(),
                    rs.getTimestamp("read_at") == null
                        ? null
                        : rs.getTimestamp("read_at").toInstant(),
                    rs.getString("posting_id"),
                    targetStatus(rs.getString("posting_id"), current),
                    inquiryId(rs.getObject("inquiry_id")),
                    inquiryId(rs.getObject("post_id"))),
            memberId,
            limit,
            offset);
    items = withPostStatus(items);
    long total =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM notification WHERE member_id = ?", Long.class, memberId);
    long unread =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM notification WHERE member_id = ? AND read_at IS NULL",
            Long.class,
            memberId);
    return new NotificationPage(items, unread, total);
  }

  public NotificationView markRead(long memberId, String id) {
    jdbc.update(
        "UPDATE notification SET read_at = COALESCE(read_at, ?) WHERE member_id = ? AND id = ?",
        Timestamp.from(clock.instant()),
        memberId,
        id);
    CatalogState current = currentCatalog();
    var rows =
        jdbc.query(
            """
            SELECT id, notification_type, title, message, created_at, read_at, posting_id, inquiry_id, post_id
            FROM notification WHERE member_id = ? AND id = ?
            """,
            (rs, row) ->
                new NotificationView(
                    rs.getString("id"),
                    rs.getString("notification_type"),
                    rs.getString("title"),
                    rs.getString("message"),
                    rs.getTimestamp("created_at").toInstant(),
                    rs.getTimestamp("read_at").toInstant(),
                    rs.getString("posting_id"),
                    targetStatus(rs.getString("posting_id"), current),
                    inquiryId(rs.getObject("inquiry_id")),
                    inquiryId(rs.getObject("post_id"))),
            memberId,
            id);
    if (rows.isEmpty()) throw notFound();
    return withPostStatus(rows).getFirst();
  }

  public void generatePending() {
    Long bookmarks = jdbc.queryForObject("SELECT COUNT(*) FROM job_posting_bookmark", Long.class);
    if (bookmarks == null || bookmarks == 0) return;
    generate(null, catalog.all());
  }

  private void generate(Long memberId, Map<String, PostingSummary> postings) {
    String ownerFilter = memberId == null ? "" : " AND b.member_id = ?";
    Object[] args = memberId == null ? new Object[0] : new Object[] {memberId};
    List<Bookmark> bookmarks =
        jdbc.query(
            """
            SELECT b.member_id, b.posting_id, b.created_at FROM job_posting_bookmark b
            JOIN app_member m ON m.id = b.member_id
            WHERE m.status = 'ACTIVE' AND m.deleted_at IS NULL
            """
                + ownerFilter,
            (rs, row) ->
                new Bookmark(
                    rs.getLong("member_id"),
                    rs.getString("posting_id"),
                    rs.getTimestamp("created_at").toInstant()),
            args);
    Instant now = clock.instant();
    Instant cutoff = now.plus(warningWindow);
    for (Bookmark bookmark : bookmarks) {
      PostingSummary posting = postings.get(bookmark.postingId());
      if (posting == null || posting.rolling() || posting.deadlineAt() == null) continue;
      Instant deadline = posting.deadlineAt().truncatedTo(ChronoUnit.MICROS);
      if (deadline.isAfter(cutoff) || bookmark.createdAt().isAfter(deadline)) continue;
      String eventKey = bookmark.memberId() + ":" + bookmark.postingId() + ":" + deadline;
      String id = UUID.nameUUIDFromBytes(eventKey.getBytes(StandardCharsets.UTF_8)).toString();
      String timing = deadline.isAfter(now) ? "공고의 마감이 다가옵니다." : "공고가 마감되었습니다.";
      String message =
          posting.companyName()
              + " · "
              + posting.title()
              + " "
              + timing
              + " (마감: "
              + DEADLINE_FORMAT.format(deadline)
              + " 한국시간)";
      // 확인 후 즐겨찾기가 해제됐으면 생성하지 않는다. 고유 키로 여러 서버의 재실행도 중복을 막는다.
      jdbc.update(
          """
          INSERT INTO notification
            (id, member_id, notification_type, posting_id, deadline_at, title, message, created_at, read_at)
          SELECT ?, b.member_id, ?, b.posting_id, ?, ?, ?, ?, NULL
          FROM job_posting_bookmark b JOIN app_member m ON m.id = b.member_id
          WHERE b.member_id = ? AND b.posting_id = ? AND b.created_at <= ?
            AND m.status = 'ACTIVE' AND m.deleted_at IS NULL
          ON DUPLICATE KEY UPDATE id = notification.id
          """,
          id,
          TYPE,
          Timestamp.from(deadline),
          "즐겨찾기 공고 마감 알림",
          message,
          Timestamp.from(now),
          bookmark.memberId(),
          bookmark.postingId(),
          Timestamp.from(deadline));
    }
  }

  private CatalogState currentCatalog() {
    try {
      return new CatalogState(true, catalog.all());
    } catch (PostingCatalogUnavailableException unavailable) {
      // 공고 서버 장애가 개인 알림 이력을 숨기거나 삭제된 공고로 오인되게 하지 않는다.
      return new CatalogState(false, Map.of());
    }
  }

  /** 공고가 없는 알림(문의 답변 알림)은 공고 상태를 계산하지 않는다. */
  private String targetStatus(String postingId, CatalogState current) {
    if (postingId == null) return null;
    if (!current.available()) return "UNAVAILABLE";
    PostingSummary posting = current.postings().get(postingId);
    if (posting == null) return "DELETED";
    if (!posting.rolling()
        && posting.deadlineAt() != null
        && !posting.deadlineAt().isAfter(clock.instant())) return "CLOSED";
    return "AVAILABLE";
  }

  /**
   * 커뮤니티 댓글 알림의 대상 글 상태 (S15P31B103-291). 공용 알림이 커뮤니티 코드에 기대지 않도록 글 표를 직접 한 번에 읽는다. 글 알림이 없으면 글
   * 표를 읽지 않는다.
   */
  private List<NotificationView> withPostStatus(List<NotificationView> items) {
    List<Long> postIds =
        items.stream().map(NotificationView::postId).filter(id -> id != null).distinct().toList();
    if (postIds.isEmpty()) return items;
    String placeholders = String.join(",", postIds.stream().map(id -> "?").toList());
    Set<Long> visible =
        new HashSet<>(
            jdbc.queryForList(
                "SELECT id FROM community_post WHERE id IN ("
                    + placeholders
                    + ") AND deleted_at IS NULL AND author_deleted_at IS NULL",
                Long.class,
                postIds.toArray()));
    return items.stream()
        .map(
            item ->
                item.postId() == null
                    ? item
                    : new NotificationView(
                        item.id(),
                        item.type(),
                        item.title(),
                        item.message(),
                        item.createdAt(),
                        item.readAt(),
                        item.postingId(),
                        visible.contains(item.postId()) ? "AVAILABLE" : "DELETED",
                        item.inquiryId(),
                        item.postId()))
        .toList();
  }

  private static Long inquiryId(Object value) {
    return value == null ? null : ((Number) value).longValue();
  }

  private NotificationException notFound() {
    return new NotificationException(
        HttpStatus.NOT_FOUND, "NOTIFICATION_NOT_FOUND", "알림을 찾을 수 없습니다.");
  }

  private record Bookmark(long memberId, String postingId, Instant createdAt) {}

  private record CatalogState(boolean available, Map<String, PostingSummary> postings) {}
}
