package com.jobis.api.experience;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public record ExperienceView(
    String id,
    String title,
    String content,
    LocalDate startYm,
    LocalDate endYm,
    String role,
    String action,
    String result,
    List<String> skills,
    long revision,
    Instant createdAt,
    Instant updatedAt) {}
