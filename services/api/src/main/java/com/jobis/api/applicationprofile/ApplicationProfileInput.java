package com.jobis.api.applicationprofile;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public record ApplicationProfileInput(
    @NotBlank @Size(max=19) String expectedOwnerId,
    @NotNull @PositiveOrZero Long revision,
    @NotNull @Size(max=100) List<@NotNull @Valid Row> rows) {
  public record Row(@NotNull UUID id, @NotNull ApplicationProfileSchema.Kind kind,
      @NotBlank @Size(max=120) String title,
      @NotNull @Size(max=40) Map<@NotBlank String, @NotNull @Size(max=5000) String> values) {}
}
