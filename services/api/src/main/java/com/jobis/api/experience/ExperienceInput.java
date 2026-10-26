package com.jobis.api.experience;

import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record ExperienceInput(
    @NotNull UUID id,
    @NotBlank @Size(max = 300) String title,
    @NotBlank @Size(max = 50000) String content,
    LocalDate startYm,
    LocalDate endYm,
    @Size(max = 10000) String role,
    @Size(max = 10000) String action,
    @Size(max = 10000) String result,
    @NotNull @Size(max = 30) List<@NotBlank @Size(max = 100) String> skills,
    @NotNull @PositiveOrZero Long revision) {

  @AssertTrue(message = "종료 월은 시작 월 이후여야 하며 월의 첫날로 입력해야 합니다.")
  public boolean isPeriodValid() {
    return (startYm == null || startYm.getDayOfMonth() == 1)
        && (endYm == null || endYm.getDayOfMonth() == 1)
        && (startYm == null || endYm == null || !endYm.isBefore(startYm));
  }
}
