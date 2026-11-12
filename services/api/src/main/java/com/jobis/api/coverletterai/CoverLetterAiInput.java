package com.jobis.api.coverletterai;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record CoverLetterAiInput(
    @NotBlank @Size(max = 5000) String question,
    @Size(max = 500) String jobContext,
    @Size(max = 191) String postingId,
    @Size(max = 191) String positionId,
    @NotNull @Min(0) @Max(10000) Integer maxLength,
    @NotNull @Pattern(regexp = "draft|revise") String mode,
    @Size(max = 30000) String currentAnswer,
    @AssertTrue boolean questionConfirmed) {

  @AssertTrue(message = "첨삭에는 현재 답변이 필요합니다.")
  public boolean isRevisionAnswerPresent() {
    return !"revise".equals(mode) || currentAnswer != null && !currentAnswer.isBlank();
  }

  @AssertTrue(message = "공고와 직무 식별자는 함께 필요합니다.")
  public boolean isPostingSelectionComplete() {
    return hasText(postingId) == hasText(positionId);
  }

  private static boolean hasText(String value) {
    return value != null && !value.isBlank();
  }
}
