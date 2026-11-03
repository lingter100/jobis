package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.UUID;

public final class DraftRecheckInput {
  private DraftRecheckInput() {}
  public record Request(@NotNull UUID id,@NotBlank @Size(max=19) String expectedOwnerId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String approvalHash) {}
  public record Lease(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken) {}
  public record Result(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String approvalHash,
      @Valid DraftApprovalInput.Manifest observation,
      @Pattern(regexp="PC_DRAFT_RECHECK_(?:LOGIN_REQUIRED|UNSUPPORTED|UNAVAILABLE|INTERRUPTED)") String errorCode,
      @Size(max=500) String nextUrl,
      @NotNull @AssertFalse Boolean writeAttempted,@NotNull @AssertFalse Boolean submissionAuthorized) {}
}
