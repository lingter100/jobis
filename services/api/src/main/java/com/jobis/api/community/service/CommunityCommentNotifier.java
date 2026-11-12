package com.jobis.api.community.service;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.community.domain.CommunityMemberBlockId;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.repository.CommunityCommentRepository;
import com.jobis.api.community.repository.CommunityMemberBlockRepository;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 내 글의 새 댓글을 글쓴이에게 알린다 (S15P31B103-291, WF-NOT). 댓글과 같은 트랜잭션에서 공용 notification 표에
 * COMMUNITY_COMMENT를 남긴다. 실시간 푸시는 없고 알림 목록 조회로 본다.
 *
 * <p>안 읽은 동안 같은 글의 댓글은 한 건으로 묶는다. 알림 ID를 회원·글·그 글의 댓글 알림을 마지막으로 읽은 시각으로 정해, 동시에 댓글이 달려도 행이
 * 하나다. 새 댓글이 오면 개수를 다시 세고 맨 위로 올린다. 알림 문구는 저장할 때 고정되므로 댓글 본문과 작성자 가명은 넣지 않는다(나중에 숨긴 댓글
 * 내용이 남지 않게 한다). 동시에 들어온 댓글이면 개수가 한 박자 늦게 보일 수 있다.
 */
@Component
public class CommunityCommentNotifier {

  static final String TYPE = "COMMUNITY_COMMENT";
  static final String TITLE = "내 글에 새 댓글이 달렸어요";
  static final int TITLE_PREVIEW_LENGTH = 30;

  private final JdbcTemplate jdbc;
  private final CommunityCommentRepository commentRepository;
  private final CommunityMemberBlockRepository blockRepository;

  public CommunityCommentNotifier(
      JdbcTemplate jdbc,
      CommunityCommentRepository commentRepository,
      CommunityMemberBlockRepository blockRepository) {
    this.jdbc = jdbc;
    this.commentRepository = commentRepository;
    this.blockRepository = blockRepository;
  }

  /**
   * 댓글을 저장한 뒤 부른다. 본인 댓글, 글쓴이가 댓글 쓴 회원을 차단한 경우, 탈퇴한 글쓴이는 알리지 않는다. 정지된 글쓴이는 알림을 받아 두었다가 정지가
   * 풀린 뒤 본다.
   */
  void commented(CommunityPost post, Long commenterId, Instant now) {
    Member owner = post.getAuthor();
    Long ownerId = owner.getId();
    if (ownerId.equals(commenterId)
        || owner.getStatus() == MemberStatus.WITHDRAWN
        || owner.getDeletedAt() != null
        || blockRepository.existsById(new CommunityMemberBlockId(ownerId, commenterId))) {
      return;
    }
    Instant lastRead = lastReadAt(ownerId, post.getId());
    long count =
        commentRepository.countNewForOwner(
            post.getId(), ownerId, lastRead == null ? Instant.EPOCH : lastRead);
    if (count < 1) {
      return;
    }
    String episode =
        TYPE + ":" + ownerId + ":" + post.getId() + ":" + (lastRead == null ? "-" : lastRead);
    jdbc.update(
        """
        INSERT INTO notification
          (id, member_id, notification_type, post_id, title, message, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE message = VALUES(message), created_at = VALUES(created_at)
        """,
        UUID.nameUUIDFromBytes(episode.getBytes(StandardCharsets.UTF_8)).toString(),
        ownerId,
        TYPE,
        post.getId(),
        TITLE,
        message(post.getTitle(), count),
        Timestamp.from(now));
  }

  /** ‘글 제목 앞 30자’에 새 댓글 N개 */
  static String message(String title, long count) {
    String preview =
        title.codePointCount(0, title.length()) <= TITLE_PREVIEW_LENGTH
            ? title
            : title.substring(0, title.offsetByCodePoints(0, TITLE_PREVIEW_LENGTH)) + "…";
    return "‘" + preview + "’에 새 댓글 " + count + "개";
  }

  private Instant lastReadAt(Long ownerId, Long postId) {
    Timestamp read =
        jdbc.queryForObject(
            "SELECT MAX(read_at) FROM notification"
                + " WHERE member_id = ? AND notification_type = ? AND post_id = ?",
            Timestamp.class,
            ownerId,
            TYPE,
            postId);
    return read == null ? null : read.toInstant();
  }
}
