package com.jobis.api.coverletterai;

import com.jobis.api.experience.ExperienceService;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

@Service
public class CoverLetterAiService {
  private final ExperienceService experiences;
  private final CoverLetterAiGateway gateway;
  private final CoverLetterAiUsageGuard usageGuard;

  public CoverLetterAiService(
      ExperienceService experiences,
      CoverLetterAiGateway gateway,
      CoverLetterAiUsageGuard usageGuard) {
    this.experiences = experiences;
    this.gateway = gateway;
    this.usageGuard = usageGuard;
  }

  public CoverLetterAiResult generate(long memberId, CoverLetterAiInput input, String requestId) {
    usageGuard.acquire(memberId);
    try {
      var selected =
          experiences.list(memberId).stream()
              .limit(20)
              .map(
                  experience ->
                      new CoverLetterAiGateway.Experience(
                          experience.id(),
                          clip(experience.title(), 300),
                          clip(experience.content(), 4000),
                          clip(experience.role(), 2000),
                          clip(experience.action(), 2000),
                          clip(experience.result(), 2000),
                          experience.skills().stream().limit(20).toList()))
              .toList();
      var request =
          new CoverLetterAiGateway.Request(
              input.question().strip(),
              clip(input.jobContext(), 500),
              input.maxLength(),
              input.mode(),
              input.currentAnswer() == null ? "" : input.currentAnswer(),
              selected);
      return validate(gateway.generate(request, requestId), selected, input.maxLength());
    } finally {
      usageGuard.release(memberId);
    }
  }

  private CoverLetterAiResult validate(
      CoverLetterAiResult result,
      List<CoverLetterAiGateway.Experience> selected,
      int maxLength) {
    if (result == null
        || result.model() == null
        || result.model().isBlank()
        || result.model().length() > 100
        || result.answer() == null
        || result.answer().isBlank()
        || result.reasons() == null
        || result.evidence() == null
        || result.missingInformation() == null) throw CoverLetterAiException.invalidOutput();
    // HTML textarea maxlength와 JavaScript String.length가 사용하는 UTF-16 코드 단위로 검증한다.
    int characters = result.answer().length();
    int minimumLength = minimumLength(maxLength);
    int targetLength = targetLength(maxLength);
    if (characters != result.characterCount()
        || result.minimumLength() != minimumLength
        || result.targetLength() != targetLength
        || result.maxLength() != maxLength
        || maxLength > 0 && characters > maxLength
        || maxLength == 0 && characters > 1000) throw CoverLetterAiException.invalidOutput();
    if (minimumLength > 0 && characters < minimumLength) {
      throw CoverLetterAiException.lengthTargetNotMet();
    }

    var reasons = validatedTextList(result.reasons(), 1, 8, 1000);
    var missingInformation = validatedTextList(result.missingInformation(), 0, 8, 1000);
    if (result.evidence().size() > 20) throw CoverLetterAiException.invalidOutput();

    Map<String, String> titles = new HashMap<>();
    for (var experience : selected) titles.put(experience.id(), experience.title());
    var evidence =
        result.evidence().stream()
            .filter(item -> item != null && titles.containsKey(item.experienceId()))
            .map(
                item ->
                    new CoverLetterAiResult.Evidence(
                        item.experienceId(),
                        titles.get(item.experienceId()),
                        validatedTextList(item.usedFacts(), 0, 8, 500)))
            .toList();
    return new CoverLetterAiResult(
        result.model(),
        result.answer(),
        characters,
        minimumLength,
        targetLength,
        maxLength,
        reasons,
        evidence,
        missingInformation,
        result.safetyTrimmed());
  }

  private static int minimumLength(int maxLength) {
    return maxLength > 0 ? (maxLength * 90 + 99) / 100 : 0;
  }

  private static int targetLength(int maxLength) {
    return maxLength > 0 ? (maxLength * 97 + 99) / 100 : 0;
  }

  private static List<String> validatedTextList(
      List<String> values, int minItems, int maxItems, int maxCharacters) {
    if (values == null || values.size() < minItems || values.size() > maxItems) {
      throw CoverLetterAiException.invalidOutput();
    }
    for (String value : values) {
      if (value == null || value.isBlank() || value.length() > maxCharacters) {
        throw CoverLetterAiException.invalidOutput();
      }
    }
    return List.copyOf(values);
  }

  private static String clip(String value, int maxCodePoints) {
    if (value == null) return "";
    if (value.codePointCount(0, value.length()) <= maxCodePoints) return value;
    return value.substring(0, value.offsetByCodePoints(0, maxCodePoints));
  }
}
