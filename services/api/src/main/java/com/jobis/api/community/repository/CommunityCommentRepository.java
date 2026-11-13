package com.jobis.api.community.repository;

import com.jobis.api.community.domain.CommunityComment;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CommunityCommentRepository extends JpaRepository<CommunityComment, Long> {

  /** 작성자의 댓글 중 접수 신고가 있는 것. 이용 정지 때 함께 숨긴다 (CommunityModerationService). */
  @Query(
      "select c from CommunityComment c where c.author.id = :memberId and exists ("
          + " select 1 from ContentReport r"
          + " where r.targetType = com.jobis.api.community.domain.ReportTargetType.COMMENT"
          + " and r.targetId = c.id"
          + " and r.status = com.jobis.api.community.domain.ReportStatus.RECEIVED)"
          + " order by c.id")
  List<CommunityComment> findWithReceivedReportsByAuthor(@Param("memberId") Long memberId);

  /** 도배 방지: 회원이 마지막으로 쓴 댓글의 시각. 숨긴 댓글도 센다. 없으면 null이다. */
  @Query("select max(c.createdAt) from CommunityComment c where c.author.id = :memberId")
  Instant findLastCreatedAt(@Param("memberId") Long memberId);

  /** 도배 방지: 기준 시각 이후 회원이 쓴 댓글 수. 숨긴 댓글도 센다. */
  @Query(
      "select count(c) from CommunityComment c"
          + " where c.author.id = :memberId and c.createdAt >= :since")
  long countByAuthorSince(@Param("memberId") Long memberId, @Param("since") Instant since);

  /** 도배 방지: 기준 시각 이후 회원이 한 글에 쓴 댓글 본문. 같은 내용 판단에 쓴다. */
  @Query(
      "select c.body from CommunityComment c where c.author.id = :memberId"
          + " and c.post.id = :postId and c.createdAt >= :since")
  List<String> findBodiesOnPostSince(
      @Param("memberId") Long memberId,
      @Param("postId") Long postId,
      @Param("since") Instant since);

  /**
   * 댓글 알림의 새 댓글 수 (S15P31B103-291): 기준 시각 뒤에 글쓴이가 아닌 회원이 단 댓글. 관리자가 숨긴 댓글과 글쓴이가 차단한 회원의 댓글은
   * 세지 않는다.
   */
  @Query(
      "select count(c) from CommunityComment c"
          + " where c.post.id = :postId and c.author.id <> :ownerId and c.hiddenAt is null"
          + " and c.createdAt > :since"
          + " and not exists ("
          + "   select 1 from CommunityMemberBlock b"
          + "   where b.id.blockerId = :ownerId and b.id.blockedId = c.author.id)")
  long countNewForOwner(
      @Param("postId") Long postId, @Param("ownerId") Long ownerId, @Param("since") Instant since);

  /**
   * 내 댓글, 최신순 (S15P31B103-288). 관리자가 숨긴 댓글과, 원글이 관리자 숨김·작성자 삭제이거나 내가 차단한 회원의 글이면 뺀다. 원글 제목을
   * 함께 보여 주려고 글을 같이 읽는다.
   */
  @Query(
      "select c from CommunityComment c join fetch c.post p"
          + " where c.author.id = :viewerId and c.hiddenAt is null and "
          + CommunityPostRepository.VISIBLE_TO_VIEWER
          + " order by c.createdAt desc, c.id desc")
  Slice<CommunityComment> findMine(@Param("viewerId") Long viewerId, Pageable pageable);

  /** 오래된 댓글부터. 숨긴 댓글과 조회자가 차단한 회원의 댓글은 뺀다. */
  @Query(
      "select c from CommunityComment c join fetch c.author"
          + " where c.post.id = :postId and c.hiddenAt is null"
          + " and not exists ("
          + "   select 1 from CommunityMemberBlock b"
          + "   where b.id.blockerId = :viewerId and b.id.blockedId = c.author.id)"
          + " order by c.createdAt asc, c.id asc")
  Slice<CommunityComment> findVisibleByPostId(
      @Param("postId") Long postId, @Param("viewerId") Long viewerId, Pageable pageable);
}
