package com.jobis.api.coverletterai;

import com.fasterxml.jackson.annotation.JsonProperty;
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
    List<String> usedExperienceIds,
    List<String> matchedJobRequirementIds,
    List<String> missingInformation,
    boolean safetyTrimmed,
    boolean corrected) {

  @JsonProperty(value = "lengthRequirementMet", access = JsonProperty.Access.READ_ONLY)
  public boolean lengthRequirementMet() {
    return minimumLength <= 0 || characterCount >= minimumLength;
  }

  public record Evidence(String experienceId, String title, List<String> usedFacts) {}
}
