package com.jobis.api.inquiry;

import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface InquiryRepository extends JpaRepository<Inquiry, Long> {

  Optional<Inquiry> findByMemberIdAndClientRequestId(Long memberId, String clientRequestId);

  Optional<Inquiry> findByIdAndMemberId(Long id, Long memberId);

  Slice<Inquiry> findByMemberIdOrderByIdDesc(Long memberId, Pageable pageable);

  /** 그날 마지막 접수번호. 접수번호가 고정 자릿수라 문자열 최댓값이 마지막 번호다. */
  @Query("select max(i.inquiryNo) from Inquiry i where i.inquiryNo like :prefix")
  String findLastInquiryNo(@Param("prefix") String prefix);
}
