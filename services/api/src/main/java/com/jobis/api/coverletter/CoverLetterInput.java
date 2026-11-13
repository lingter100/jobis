package com.jobis.api.coverletter;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

public record CoverLetterInput(
    @NotNull UUID id,
    @NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String expectedOwnerId,
    @NotNull @PositiveOrZero Long revision,
    @NotBlank @Size(max = 300) String title,
    @Size(max = 500) String jobPostingId,
    @Size(max = 500) String positionId,
    @NotNull @Size(min = 1, max = 60) List<@NotNull @Valid Item> items) {
  public record Item(
      @NotNull UUID id,
      @NotNull @Size(max = 10000) String question,
      @NotNull @Size(max = 50000) String answer,
      @NotNull @Min(0) @Max(100000) Integer maxLength) {}
}
