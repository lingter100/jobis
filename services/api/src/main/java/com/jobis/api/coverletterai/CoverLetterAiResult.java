package com.jobis.api.coverletterai;

import java.util.List;

public record CoverLetterAiResult(
    String model,
    String answer,
    int characterCount,
    int minimumLength,
    int targetLength,
    int maxLength,
    List<String> reasons,
    List<Evidence> evidence,
    List<String> missingInformation,
    boolean safetyTrimmed) {

  public record Evidence(String experienceId, String title, List<String> usedFacts) {}
}
