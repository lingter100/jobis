package com.jobis.api.community.repository;

import com.jobis.api.community.domain.CommunityPostView;
import com.jobis.api.community.domain.PostViewId;
import java.time.Instant;
import java.time.LocalDate;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CommunityPostViewRepository extends JpaRepository<CommunityPostView, PostViewId> {

  /**
   * 그날 첫 조회면 1, 이미 기록이 있으면 0을 돌려준다. 동시에 같은 글을 열어도 PK 충돌로 한 요청만 1을 받는다. {@code ON DUPLICATE KEY
   * UPDATE}는 MySQL 드라이버가 찾은 행 수를 돌려줄 수 있어 쓰지 않는다.
   */
  @Modifying
  @Query(
      value =
          "INSERT IGNORE INTO community_post_view (post_id, member_id, view_date, created_at)"
              + " VALUES (:postId, :memberId, :viewDate, :now)",
      nativeQuery = true)
  int insertIfAbsent(
      @Param("postId") Long postId,
      @Param("memberId") Long memberId,
      @Param("viewDate") LocalDate viewDate,
      @Param("now") Instant now);

  /** 보관 기간이 지난 조회 기록을 지운다. 지운 행 수를 돌려준다. */
  @Modifying
  @Query("delete from CommunityPostView v where v.id.viewDate < :cutoff")
  int deleteViewedBefore(@Param("cutoff") LocalDate cutoff);
}
