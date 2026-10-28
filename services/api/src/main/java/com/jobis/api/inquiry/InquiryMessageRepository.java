package com.jobis.api.inquiry;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface InquiryMessageRepository extends JpaRepository<InquiryMessage, Long> {

  List<InquiryMessage> findByInquiryIdOrderByIdAsc(Long inquiryId);

  Optional<InquiryMessage> findByInquiryIdAndClientRequestId(
      Long inquiryId, String clientRequestId);

  @Modifying
  @Query("delete from InquiryMessage m where m.inquiryId in :inquiryIds")
  int deleteByInquiryIds(@Param("inquiryIds") List<Long> inquiryIds);
}
