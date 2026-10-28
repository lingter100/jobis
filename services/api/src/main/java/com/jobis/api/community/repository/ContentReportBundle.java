package com.jobis.api.community.repository;

import com.jobis.api.community.domain.ReportTargetType;
import java.time.Instant;

/** 같은 대상(종류, ID)에 들어온 신고의 집계. */
public record ContentReportBundle(
    ReportTargetType targetType,
    Long targetId,
    Long reportCount,
    Instant firstReportedAt,
    Instant lastReportedAt) {}
