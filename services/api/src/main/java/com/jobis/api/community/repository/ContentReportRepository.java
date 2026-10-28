package com.jobis.api.community.repository;

import com.jobis.api.community.domain.ContentReport;
import com.jobis.api.community.domain.ReportStatus;
import com.jobis.api.community.domain.ReportTargetType;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ContentReportRepository extends JpaRepository<ContentReport, Long> {

  boolean existsByTargetTypeAndTargetIdAndReporterId(
      ReportTargetType targetType, Long targetId, Long reporterId);

  /** 같은 대상의 신고 묶음. 관리자 신고 관리에서 대상별로 한 번에 처리한다 (WF-ADM-13). */
  @Query(
      "select new com.jobis.api.community.repository.ContentReportBundle("
          + " r.targetType, r.targetId, count(r), min(r.createdAt), max(r.createdAt))"
          + " from ContentReport r"
          + " where r.status = :status and (:targetType is null or r.targetType = :targetType)"
          + " group by r.targetType, r.targetId"
          + " order by max(r.createdAt) desc, r.targetId desc")
  Slice<ContentReportBundle> findBundles(
      @Param("status") ReportStatus status,
      @Param("targetType") ReportTargetType targetType,
      Pageable pageable);

  List<ContentReport> findByTargetTypeAndTargetIdOrderByCreatedAtDescIdDesc(
      ReportTargetType targetType, Long targetId);

  long countByTargetTypeAndTargetIdAndStatus(
      ReportTargetType targetType, Long targetId, ReportStatus status);

  /** 대상의 접수 신고를 한 번에 처리한다. 바뀐 신고 수를 돌려준다. */
  @Modifying(clearAutomatically = true, flushAutomatically = true)
  @Query(
      "update ContentReport r set r.status = :to, r.handledBy = :handledBy,"
          + " r.handledAt = :now, r.updatedAt = :now"
          + " where r.targetType = :targetType and r.targetId = :targetId"
          + " and r.status = com.jobis.api.community.domain.ReportStatus.RECEIVED")
  int handleReceived(
      @Param("targetType") ReportTargetType targetType,
      @Param("targetId") Long targetId,
      @Param("to") ReportStatus to,
      @Param("handledBy") Long handledBy,
      @Param("now") Instant now);
}
