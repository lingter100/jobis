package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** 원문 없이 이전 ACK와 같은 live DOM의 현재 상태를 재개 요청에 결합한다. */
public record WebActionResumeInput(
    @NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
    @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,
    @NotNull UUID programId,@NotNull UUID resumeId,@NotNull UUID siteSessionId,
    @Min(0) @Max(9999) long lastSequence,
    @NotBlank @Pattern(regexp="[a-f0-9]{64}") String pageRevision,
    @NotBlank @Pattern(regexp="[a-f0-9]{64}") String receiptsSha256,
    @NotBlank @Pattern(regexp="[a-f0-9]{64}") String materialScopeHash,
    @NotNull @AssertTrue Boolean liveSession,@NotNull @AssertFalse Boolean submissionAuthorized,
    @NotNull @Size(max=200) List<@NotNull @Valid Acknowledgement> acknowledgements,
    @NotNull @Size(max=1600) List<@NotNull @Valid VerifiedOperation> verifiedOperations,
    @Size(max=200) List<@NotNull @Valid EffectRecheck> effectRechecks,
    @Size(max=4) List<@NotNull @Valid SavedStep> savedSteps) {
  public record SavedStep(@NotNull @Size(max=40) Map<String,Object> receipt,
      @NotNull @Size(max=16) Map<String,Object> readback) {}
  public record EffectRecheck(@NotNull @Size(max=40) Map<String,Object> receipt,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String stateSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceSha256,
      @Pattern(regexp="[a-f0-9]{64}") String fileReferenceSha256,
      @Pattern(regexp="[a-f0-9]{64}") String fieldBindingSha256,
      @NotBlank @Pattern(regexp="same_live_file_bytes|same_live_selected_value|same_live_rejected_option|same_live_rejected_value|same_live_untransferred_file|same_live_transferred_file_bytes") String verification,
      @NotNull @AssertFalse Boolean writeAttempted) {}
  public record Acknowledgement(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String operationId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String receiptSha256) {}
  public record VerifiedOperation(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String operationId,
      @NotBlank @Size(max=160) String materialRef,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String stateSha256) {}
}
