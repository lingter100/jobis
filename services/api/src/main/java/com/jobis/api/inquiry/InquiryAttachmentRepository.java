package com.jobis.api.inquiry;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface InquiryAttachmentRepository extends JpaRepository<InquiryAttachment, Long> {

  @Query(
      "select new com.jobis.api.inquiry.AttachmentMeta(a.id, a.messageId, a.originalName, "
          + "a.contentType, a.sizeBytes) from InquiryAttachment a where a.inquiryId = :inquiryId "
          + "order by a.id")
  List<AttachmentMeta> findMetaByInquiryId(@Param("inquiryId") Long inquiryId);

  Optional<InquiryAttachment> findByIdAndInquiryId(Long id, Long inquiryId);

  long countByInquiryId(Long inquiryId);

  @Modifying
  @Query("delete from InquiryAttachment a where a.inquiryId in :inquiryIds")
  int deleteByInquiryIds(@Param("inquiryIds") List<Long> inquiryIds);
}
