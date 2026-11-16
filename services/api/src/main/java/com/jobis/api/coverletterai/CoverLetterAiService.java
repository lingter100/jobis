package com.jobis.api.coverletterai;

import com.jobis.api.experience.ExperienceService;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

@Service
public class CoverLetterAiService {
  private final ExperienceService experiences;
  private final CoverLetterAiGateway gateway;
  private final CoverLetterPostingGateway postings;
  private final CoverLetterAiUsageGuard usageGuard;

  public CoverLetterAiService(
      ExperienceService experiences,
      CoverLetterAiGateway gateway,
      CoverLetterPostingGateway postings,
      CoverLetterAiUsageGuard usageGuard) {
    this.experiences = experiences;
    this.gateway = gateway;
    this.postings = postings;
    this.usageGuard = usageGuard;
  }

  public CoverLetterAiResult generate(long memberId, CoverLetterAiInput input, String requestId) {
    usageGuard.acquire(memberId);
    try {
      var jobPosting =
          hasText(input.postingId())
              ? postings.load(input.postingId().strip(), input.positionId().strip())
              : null;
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
              jobPosting == null ? clip(input.jobContext(), 500) : "",
              jobPosting,
              input.maxLength(),
              input.mode(),
              input.currentAnswer() == null ? "" : input.currentAnswer(),
              selected);
      return validate(
          gateway.generate(request, requestId), selected, jobPosting, input.maxLength());
    } finally {
      usageGuard.release(memberId);
    }
  }

  private CoverLetterAiResult validate(
      CoverLetterAiResult result,
      List<CoverLetterAiGateway.Experience> selected,
      CoverLetterAiGateway.JobPosting jobPosting,
      int maxLength) {
    if (result == null
        || result.model() == null
        || result.model().isBlank()
        || result.model().length() > 100
        || result.answer() == null
        || result.answer().isBlank()
        || result.reasons() == null
        || result.evidence() == null
        || result.usedExperienceIds() == null
        || result.matchedJobRequirementIds() == null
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
    var usedExperienceIds =
        evidence.stream()
            .map(CoverLetterAiResult.Evidence::experienceId)
            .distinct()
            .toList();
    validatedIdList(result.usedExperienceIds(), 20);
    validatedIdList(result.matchedJobRequirementIds(), 64);
    Set<String> allowedRequirementIds = requirementIds(jobPosting);
    var matchedJobRequirementIds =
        result.matchedJobRequirementIds().stream()
            .filter(allowedRequirementIds::contains)
            .distinct()
            .toList();
    if (!allowedRequirementIds.isEmpty()
        // 모델이 부족한 정보를 밝힌 초안은 경험 근거가 없어도 돌려준다. 사용자가 무엇을 채울지 알 수 있다.
        && (matchedJobRequirementIds.isEmpty()
            || !selected.isEmpty() && evidence.isEmpty() && missingInformation.isEmpty())) {
      throw CoverLetterAiException.jobContextNotMet();
    }
    return new CoverLetterAiResult(
        result.model(),
        result.answer(),
        characters,
        minimumLength,
        targetLength,
        maxLength,
        reasons,
        evidence,
        usedExperienceIds,
        matchedJobRequirementIds,
        missingInformation,
        result.safetyTrimmed(),
        result.corrected());
  }

  private static int minimumLength(int maxLength) {
    return maxLength > 0 ? (maxLength * 90 + 99) / 100 : 0;
  }

  // AI 서비스(cover_letter.py)의 _target_length와 같은 식이어야 한다. 다르면 모든 응답이 검증에서 떨어진다.
  private static int targetLength(int maxLength) {
    return maxLength > 0 ? (maxLength * 95 + 99) / 100 : 0;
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

  private static void validatedIdList(List<String> values, int maxItems) {
    if (values == null || values.size() > maxItems) throw CoverLetterAiException.invalidOutput();
    for (String value : values) {
      if (value == null || value.isBlank() || value.length() > 100) {
        throw CoverLetterAiException.invalidOutput();
      }
    }
  }

  private static Set<String> requirementIds(CoverLetterAiGateway.JobPosting posting) {
    if (posting == null) return Set.of();
    var ids = new LinkedHashSet<String>();
    if (hasText(posting.description())) ids.add("posting-description");
    addIndexedIds(ids, "responsibility-", posting.responsibilities());
    addIndexedIds(ids, "qualification-", posting.qualifications());
    addIndexedIds(ids, "preferred-qualification-", posting.preferredQualifications());
    return Set.copyOf(ids);
  }

  private static void addIndexedIds(Set<String> ids, String prefix, List<String> values) {
    for (int index = 0; index < values.size(); index++) ids.add(prefix + (index + 1));
  }

  private static boolean hasText(String value) {
    return value != null && !value.isBlank();
  }

  private static String clip(String value, int maxCodePoints) {
    if (value == null) return "";
    if (value.codePointCount(0, value.length()) <= maxCodePoints) return value;
    return value.substring(0, value.offsetByCodePoints(0, maxCodePoints));
  }
}
