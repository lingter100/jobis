package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.UUID;

public final class WebActionRecheckInput {
  private WebActionRecheckInput() {}
  public record Request(@NotNull UUID id,@NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId) {}
  public record Lease(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken) {}
  public record Result(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String snapshotHash,@Valid WebActionProgramInput.Readback readback,
      @Pattern(regexp="PC_GENERIC_RECHECK_[A-Z_]{1,80}") String errorCode,
      @NotNull @AssertFalse Boolean writeAttempted,@NotNull @AssertFalse Boolean submissionAuthorized) {}
}
