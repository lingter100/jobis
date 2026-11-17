package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

public final class InputJobInput {
  private InputJobInput() {}
  public record Create(@NotNull UUID id,@NotBlank @Size(max=19) String expectedOwnerId,
      @NotNull UUID deviceId,@NotBlank @Size(max=200) String postingId,@NotBlank @Size(max=200) String positionId) {}
  public record Start(@NotBlank @Size(max=19) String expectedOwnerId,@NotNull UUID approvalId) {}
  /** 끝난 작업을 사용자가 닫는다. submitted는 직접 제출했다는 사용자의 표시, withdrawn은 지원 그만두기다. */
  public record Close(@NotBlank @Size(max=19) String expectedOwnerId,@NotBlank @Pattern(regexp="submitted|withdrawn") String outcome) {}
  public record Lease(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken) {}
  public record Begin(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotNull UUID observationId,@NotNull UUID approvalId) {}
  public record Observed(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,@NotNull UUID observationId) {}
  public record Receipt(@NotBlank @Pattern(regexp="[a-zA-Z0-9_-]{1,80}") String fieldRef,
      @NotBlank @Size(max=100) String materialRef,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sha256,
      @NotNull @AssertTrue Boolean inputVerified,@NotNull @AssertFalse Boolean persisted,
      @NotNull @AssertFalse Boolean submissionAuthorized) {}
  public record Result(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotNull UUID observationId,@NotNull UUID approvalId,
      @NotNull @Size(min=1,max=80) List<@NotNull @Valid Receipt> receipts) {}
  public record Reobserve(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotNull UUID approvalId,@NotNull UUID observationId,
      @NotNull @Size(max=80) List<@NotNull @Valid Receipt> receipts,
      @Pattern(regexp="CONDITIONAL|NEXT|ADD_ROW") String transitionKind,
      @Pattern(regexp="[a-zA-Z0-9_-]{1,80}") String navigationRef) {
    public Reobserve { if(transitionKind==null)transitionKind="CONDITIONAL"; }
  }
  public record Failed(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="PC_(?:INPUT|SITE|APP|NETWORK|LOGIN|EXISTING|APPROVED|ANSWER|FILE|EXACT|UPLOAD|SESSION)_[A-Z_]{1,45}") String errorCode) {}
}
