package com.jobis.api.community.repository;

import com.jobis.api.community.domain.CommunityTopic;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CommunityTopicRepository extends JpaRepository<CommunityTopic, Long> {

  Optional<CommunityTopic> findByNormalizedName(String normalizedName);

  /** 도배 방지: 기준 시각 이후 회원이 만든 주제 수. */
  @Query(
      "select count(t) from CommunityTopic t"
          + " where t.createdBy.id = :memberId and t.createdAt >= :since")
  long countCreatedSince(@Param("memberId") Long memberId, @Param("since") Instant since);

  /**
   * 자동완성: 정리한 이름에 검색어가 들어간 주제를 보이는 글이 많은 순, 같으면 이름순으로. 관리자가 숨긴 글과 작성자가 삭제한 글은 세지 않는다.
   * 검색어에는 LIKE 특수 문자(%, _)가 들어오지 않는다(서비스에서 허용 문자만 통과).
   */
  @Query(
      "select new com.jobis.api.community.repository.CommunityTopicCount(t.id, t.name, count(p.id))"
          + " from CommunityTopic t"
          + " left join CommunityPost p on p.topic = t"
          + " and p.hiddenAt is null and p.authorDeletedAt is null"
          + " where t.normalizedName like :pattern"
          + " group by t.id, t.name"
          + " order by count(p.id) desc, t.name asc")
  List<CommunityTopicCount> search(@Param("pattern") String pattern, Limit limit);
}
