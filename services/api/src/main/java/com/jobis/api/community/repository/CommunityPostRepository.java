package com.jobis.api.community.repository;

import com.jobis.api.community.domain.CommunityPost;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Limit;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CommunityPostRepository extends JpaRepository<CommunityPost, Long> {

  /** 작성자의 글 중 접수 신고가 있는 것. 이용 정지 때 함께 숨긴다 (CommunityModerationService). */
  @Query(
      "select p from CommunityPost p where p.author.id = :memberId and exists ("
          + " select 1 from ContentReport r"
          + " where r.targetType = com.jobis.api.community.domain.ReportTargetType.POST"
          + " and r.targetId = p.id"
          + " and r.status = com.jobis.api.community.domain.ReportStatus.RECEIVED)"
          + " order by p.id")
  List<CommunityPost> findWithReceivedReportsByAuthor(@Param("memberId") Long memberId);

  /** 관리자가 숨기지 않았고 작성자도 삭제하지 않은 글. */
  String VISIBLE = "p.hiddenAt is null and p.authorDeletedAt is null";

  /**
   * 숨긴 글·작성자가 삭제한 글과 조회자가 차단한 회원의 글을 뺀다. 비로그인(viewerId = null)이면 차단 조건은 항상 통과한다.
   */
  String VISIBLE_TO_VIEWER =
      """
      p.hiddenAt is null
      and p.authorDeletedAt is null
      and not exists (
        select 1 from CommunityMemberBlock b
        where b.id.blockerId = :viewerId and b.id.blockedId = p.author.id)
      """;

  @Query(
      "select p from CommunityPost p join fetch p.author left join fetch p.topic where "
          + VISIBLE_TO_VIEWER)
  Slice<CommunityPost> findFeed(@Param("viewerId") Long viewerId, Pageable pageable);

  /** 주제별 글. 피드와 같은 정렬·차단·숨김·작성자 삭제 조건을 쓴다 (WF-CMT-07). */
  @Query(
      "select p from CommunityPost p join fetch p.author left join fetch p.topic"
          + " where p.topic.id = :topicId and "
          + VISIBLE_TO_VIEWER)
  Slice<CommunityPost> findByTopic(
      @Param("topicId") Long topicId, @Param("viewerId") Long viewerId, Pageable pageable);

  /**
   * 글 검색 (S15P31B103-288). 제목·본문·주제 이름에서 공백을 지운 소문자 문자열에 두 패턴 중 하나가 들어 있는 보이는 글을 최신순으로 준다.
   * 패턴은 공백 없는 소문자이고 {@code !}로 {@code % _ !}를 이스케이프한다(역슬래시는 MySQL 문자열 이스케이프와 겹쳐 쓰지 않는다). 자판
   * 변환이 없으면 두 패턴은 같다.
   */
  @Query(
      "select p from CommunityPost p join fetch p.author left join fetch p.topic t where ("
          + " replace(lower(p.title), ' ', '') like :pattern escape '!'"
          + " or replace(lower(p.title), ' ', '') like :alternate escape '!'"
          + " or replace(lower(p.body), ' ', '') like :pattern escape '!'"
          + " or replace(lower(p.body), ' ', '') like :alternate escape '!'"
          + " or replace(lower(t.name), ' ', '') like :pattern escape '!'"
          + " or replace(lower(t.name), ' ', '') like :alternate escape '!') and "
          + VISIBLE_TO_VIEWER
          + " order by p.createdAt desc, p.id desc")
  Slice<CommunityPost> search(
      @Param("pattern") String pattern,
      @Param("alternate") String alternate,
      @Param("viewerId") Long viewerId,
      Pageable pageable);

  /** 내가 좋아요한 글, 좋아요를 누른 순(최신 먼저). 피드와 같은 차단·관리자 숨김·작성자 삭제 조건을 쓴다 (S15P31B103-288). */
  @Query(
      "select p from CommunityPost p join fetch p.author left join fetch p.topic"
          + " join CommunityPostLike l on l.id.postId = p.id and l.id.memberId = :viewerId"
          + " where "
          + VISIBLE_TO_VIEWER
          + " order by l.createdAt desc, p.id desc")
  Slice<CommunityPost> findLikedBy(@Param("viewerId") Long viewerId, Pageable pageable);

  /** 도배 방지: 회원이 마지막으로 쓴 글의 시각. 숨김·삭제한 글도 센다. 쓴 글이 없으면 null이다. */
  @Query("select max(p.createdAt) from CommunityPost p where p.author.id = :memberId")
  Instant findLastCreatedAt(@Param("memberId") Long memberId);

  /** 도배 방지: 기준 시각 이후 회원이 쓴 글 수. 숨김·삭제한 글도 센다. */
  @Query(
      "select count(p) from CommunityPost p"
          + " where p.author.id = :memberId and p.createdAt >= :since")
  long countByAuthorSince(@Param("memberId") Long memberId, @Param("since") Instant since);

  /** 도배 방지: 기준 시각 이후 회원이 쓴 글, 최신순. 같은 내용 판단에 쓴다. */
  @Query(
      "select p from CommunityPost p where p.author.id = :memberId and p.createdAt >= :since"
          + " order by p.createdAt desc, p.id desc")
  List<CommunityPost> findByAuthorSince(
      @Param("memberId") Long memberId, @Param("since") Instant since);

  /** 주제의 보이는 글 수. 관리자가 숨긴 글과 작성자가 삭제한 글은 세지 않는다. */
  @Query("select count(p) from CommunityPost p where p.topic.id = :topicId and " + VISIBLE)
  long countVisibleByTopic(@Param("topicId") Long topicId);

  /**
   * 지금 인기 있는 글의 후보: 기간 안의 보이는 글을 기본 점수(좋아요×3 + 댓글×2 + 조회×1) 순으로 가져온다. 시간 감쇠와 최종 순서는
   * CommunityFeedService가 정한다 (요구사항 5.14.1절).
   */
  @Query(
      "select p from CommunityPost p join fetch p.author left join fetch p.topic"
          + " where p.createdAt >= :since and "
          + VISIBLE_TO_VIEWER
          + " order by (p.likeCount * 3 + p.commentCount * 2 + p.viewCount) desc, p.id desc")
  List<CommunityPost> findPopularCandidates(
      @Param("viewerId") Long viewerId, @Param("since") Instant since, Limit limit);

  /** 한 주제의 인기글 후보. 조건·정렬은 {@link #findPopularCandidates}와 같다 (WF-CMT-07). */
  @Query(
      "select p from CommunityPost p join fetch p.author left join fetch p.topic"
          + " where p.topic.id = :topicId and p.createdAt >= :since and "
          + VISIBLE_TO_VIEWER
          + " order by (p.likeCount * 3 + p.commentCount * 2 + p.viewCount) desc, p.id desc")
  List<CommunityPost> findPopularCandidatesByTopic(
      @Param("topicId") Long topicId,
      @Param("viewerId") Long viewerId,
      @Param("since") Instant since,
      Limit limit);

  @Query(
      "select p from CommunityPost p join fetch p.author left join fetch p.topic"
          + " where p.id = :id and "
          + VISIBLE)
  Optional<CommunityPost> findVisibleById(@Param("id") Long id);

  /** 한 회원이 쓴 글, 최신순. 숨긴 글과 작성자가 삭제한 글은 뺀다. */
  @Query(
      "select p from CommunityPost p join fetch p.author left join fetch p.topic"
          + " where p.author.id = :memberId and "
          + VISIBLE
          + " order by p.createdAt desc, p.id desc")
  Slice<CommunityPost> findByAuthor(@Param("memberId") Long memberId, Pageable pageable);

  /** 숨긴 글·작성자가 삭제한 글과 조회자가 차단한 회원의 글은 "보이지 않는 글"로 본다(요구사항 5.14.1절). */
  @Query(
      "select p from CommunityPost p join fetch p.author where p.id = :id and "
          + VISIBLE_TO_VIEWER)
  Optional<CommunityPost> findVisibleToViewer(
      @Param("id") Long id, @Param("viewerId") Long viewerId);

  /** 집계 수는 동시 요청에도 값이 유실되지 않도록 DB에서 직접 더한다. */
  @Modifying(clearAutomatically = true, flushAutomatically = true)
  @Query(
      "update CommunityPost p set p.viewCount = p.viewCount + 1 where p.id = :id and " + VISIBLE)
  int incrementViewCount(@Param("id") Long id);

  @Modifying(clearAutomatically = true, flushAutomatically = true)
  @Query("update CommunityPost p set p.commentCount = p.commentCount + 1 where p.id = :id")
  int incrementCommentCount(@Param("id") Long id);

  /** 관리자가 댓글을 숨기면 댓글 수에서 뺀다 (WF-ADM-13). */
  @Modifying(clearAutomatically = true, flushAutomatically = true)
  @Query(
      "update CommunityPost p set p.commentCount = p.commentCount - 1"
          + " where p.id = :id and p.commentCount > 0")
  int decrementCommentCount(@Param("id") Long id);

  @Modifying(clearAutomatically = true, flushAutomatically = true)
  @Query("update CommunityPost p set p.likeCount = p.likeCount + :delta where p.id = :id")
  int addLikeCount(@Param("id") Long id, @Param("delta") int delta);

  @Query("select p.likeCount from CommunityPost p where p.id = :id")
  int findLikeCount(@Param("id") Long id);
}
