package com.jobis.api.community.repository;

import com.jobis.api.community.domain.CommunityPostLike;
import com.jobis.api.community.domain.PostMemberId;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CommunityPostLikeRepository
    extends JpaRepository<CommunityPostLike, PostMemberId> {

  /** 목록에서 "내가 좋아요한 글" 표시용 */
  @Query(
      "select l.id.postId from CommunityPostLike l"
          + " where l.id.memberId = :memberId and l.id.postId in :postIds")
  List<Long> findLikedPostIds(
      @Param("memberId") Long memberId, @Param("postIds") Collection<Long> postIds);

  /** 삭제된 행 수를 돌려준다. 동시에 두 번 취소해도 좋아요 수는 한 번만 줄어든다. */
  @Modifying(flushAutomatically = true)
  @Query(
      "delete from CommunityPostLike l"
          + " where l.id.postId = :postId and l.id.memberId = :memberId")
  int deleteByPostAndMember(@Param("postId") Long postId, @Param("memberId") Long memberId);
}
