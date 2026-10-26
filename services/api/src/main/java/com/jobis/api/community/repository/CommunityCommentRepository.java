package com.jobis.api.community.repository;

import com.jobis.api.community.domain.CommunityComment;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CommunityCommentRepository extends JpaRepository<CommunityComment, Long> {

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
