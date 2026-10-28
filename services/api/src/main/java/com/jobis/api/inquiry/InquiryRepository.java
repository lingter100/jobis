package com.jobis.api.inquiry;

import java.time.Instant;
import java.util.List;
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

  /** 관리자 목록. 상태·유형은 비우면 거르지 않는다. */
  @Query(
      "select i from Inquiry i where (:status is null or i.status = :status) "
          + "and (:type is null or i.type = :type) order by i.id desc")
  Slice<Inquiry> findForAdmin(
      @Param("status") InquiryStatus status,
      @Param("type") InquiryType type,
      Pageable pageable);

  /** 마지막 답변 뒤 사용자 응답 없이 기한이 지난 문의 (자동 종료 대상). */
  @Query(
      "select i from Inquiry i where i.status = com.jobis.api.inquiry.InquiryStatus.ANSWERED "
          + "and i.lastAnsweredAt < :before")
  List<Inquiry> findAnsweredBefore(@Param("before") Instant before);

  /** 종료 후 보관 기간이 지난 문의 ID (삭제 대상). */
  @Query("select i.id from Inquiry i where i.closedAt < :before")
  List<Long> findIdsClosedBefore(@Param("before") Instant before);

  /** 그날 마지막 접수번호. 접수번호가 고정 자릿수라 문자열 최댓값이 마지막 번호다. */
  @Query("select max(i.inquiryNo) from Inquiry i where i.inquiryNo like :prefix")
  String findLastInquiryNo(@Param("prefix") String prefix);
}
