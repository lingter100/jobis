package com.jobis.api.inquiry;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InquiryMessageRepository extends JpaRepository<InquiryMessage, Long> {

  List<InquiryMessage> findByInquiryIdOrderByIdAsc(Long inquiryId);

  Optional<InquiryMessage> findByInquiryIdAndClientRequestId(
      Long inquiryId, String clientRequestId);
}
