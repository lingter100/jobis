package com.jobis.api.community.repository;

import com.jobis.api.community.domain.CommunityPollVote;
import com.jobis.api.community.domain.PostMemberId;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CommunityPollVoteRepository
    extends JpaRepository<CommunityPollVote, PostMemberId> {

  /** 선택지별 득표 수. 결과는 [선택지 ID, 득표 수] 쌍이다. */
  @Query(
      "select v.pollOptionId, count(v) from CommunityPollVote v"
          + " where v.id.postId = :postId group by v.pollOptionId")
  List<Object[]> countByOption(@Param("postId") Long postId);
}
