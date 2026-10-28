package com.jobis.api.notice;

import java.time.Instant;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface NoticeRepository extends JpaRepository<Notice, Long> {

  /** 게시 시각이 지난 공지만. 상단 고정을 먼저, 그다음 게시 최신순이다. */
  @Query(
      "select n from Notice n where n.publishedAt is not null and n.publishedAt <= :now "
          + "order by n.pinned desc, n.publishedAt desc, n.id desc")
  Slice<Notice> findPublished(@Param("now") Instant now, Pageable pageable);

  @Query(
      "select n from Notice n where n.id = :id and n.publishedAt is not null "
          + "and n.publishedAt <= :now")
  Optional<Notice> findPublishedById(@Param("id") Long id, @Param("now") Instant now);

  @Query("select n from Notice n order by n.id desc")
  Slice<Notice> findAllLatest(Pageable pageable);
}
