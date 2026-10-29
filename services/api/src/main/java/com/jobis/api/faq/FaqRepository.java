package com.jobis.api.faq;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface FaqRepository extends JpaRepository<Faq, Long> {

  List<Faq> findByPublishedTrue();

  List<Faq> findByCategoryOrderBySortOrderAscIdAsc(FaqCategory category);

  @Query("select max(f.sortOrder) from Faq f where f.category = :category")
  Short findMaxSortOrder(@Param("category") FaqCategory category);
}
