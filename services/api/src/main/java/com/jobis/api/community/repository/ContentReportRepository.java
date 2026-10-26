package com.jobis.api.community.repository;

import com.jobis.api.community.domain.ContentReport;
import com.jobis.api.community.domain.ReportTargetType;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ContentReportRepository extends JpaRepository<ContentReport, Long> {

  boolean existsByTargetTypeAndTargetIdAndReporterId(
      ReportTargetType targetType, Long targetId, Long reporterId);
}
