package com.jobis.api.careerinterest;

import java.time.Instant;
import java.util.List;

/** 저장한 적이 없으면 revision 0, 빈 목록, updatedAt null이다. */
public record CareerInterestView(
    String ownerId,
    long revision,
    String careerType,
    Integer totalCareerYears,
    List<String> jobCategories,
    List<String> companies,
    Instant updatedAt) {}
