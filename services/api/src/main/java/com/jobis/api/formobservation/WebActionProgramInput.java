package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class WebActionProgramInput {
  private WebActionProgramInput() {}
  public record Renew(@NotNull UUID id,@NotNull UUID programId,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,
      @NotNull java.time.Instant expectedExpiresAt,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String materialScopeHash) {}
  static boolean supportsGeneric(String header) {
    return header!=null&&header.length()<=200&&java.util.Arrays.stream(header.split(",")).anyMatch(value->value.strip().equals("generic-action.v1"));
  }
  public record Create(@NotNull UUID id,@NotNull UUID deviceId,@NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,
      @NotNull @Valid MaterialPreviewService.Input selection,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String previewHash,@Min(1) @Max(200) int maxSteps,
      @Valid WebActionSourceInput.Policy sourceAllocationPolicy,
      @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
      UUID protocolRecoverySourceJobId) {}
  public record Device(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,UUID programId) {}
  public record Bound(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,@NotNull UUID programId,
      @Min(1) @Max(10000) long sequence,@NotNull UUID siteSessionId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String observationHash,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String pageRevision,@NotNull WebActionInput.Proposal action,
      @Size(max=160) String materialRef,@Pattern(regexp="[a-f0-9]{64}") String sourceScopeKey,
      @Valid SourceBinding sourceBinding,UUID sourceAllocationId,
      @Valid WebActionSourceInput.FieldHint sourceFieldHint) {}
  public record SourceBinding(@NotBlank @Pattern(regexp="profile:[a-f0-9-]{36}") String sourceRecordRef,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceScopeKey,@NotNull Map<String,Object> receipt) {}
  public record Authorize(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,@NotNull UUID programId,
      @Min(1) @Max(10000) long sequence,@NotNull UUID siteSessionId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String observationHash,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String requestSha256,@NotNull Map<String,Object> plan) {}
  public record Result(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,@NotNull UUID programId,
      @NotBlank @Pattern(regexp="save_requested_unverified|model_stopped_unverified|needs_user_input|needs_review") String status,
      @NotNull @Size(max=200) List<@NotNull Map<String,Object>> receipts,
      @NotNull @AssertFalse Boolean submissionAuthorized,@Valid Readback readback,@Valid Completion completion,
      @Size(max=100) @Pattern(regexp="PC_[A-Z0-9_]+") String errorCode) {}
  public record Completion(@NotBlank @Pattern(regexp="generic-completion\\.v1") String schemaVersion,
      @NotNull Boolean blocked,@Min(0) @Max(20) int approvedFileCount,
      @NotNull @Size(max=256) List<@NotNull @Valid MissingRequired> missingRequired,
      @NotNull @Size(max=256) List<@NotNull @Valid MismatchedApproved> mismatchedApproved,
      @NotNull @Size(max=256) List<@NotNull @Valid PendingUpload> pendingUploads,
      @NotNull @Size(max=256) List<@NotNull @Valid UnresolvedFile> unresolvedFiles,@Valid Coverage coverage,
      @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
      @Size(max=160) List<@NotNull @Valid RemainingSourceRecord> remainingSourceRecords) {}
  public record RemainingSourceRecord(@NotBlank @Pattern(regexp="profile:[a-f0-9-]{36}") String sourceRecordRef,
      @NotBlank @Pattern(regexp="g[0-9]{1,3}") String sourceGroupAlias,
      @NotBlank @Pattern(regexp="unassigned|assigned_unconfirmed") String status,@NotNull UUID allocationId) {}
  public record Coverage(@NotBlank @Pattern(regexp="generic-coverage\\.v1") String schemaVersion,
      @Min(0) @Max(200) int pagesObserved,@Min(0) @Max(51200) int observedFields,
      @Min(0) @Max(51200) int confirmedFields,@Min(0) @Max(51200) int unprocessedFields,
      @Min(0) @Max(51200) int ambiguousFields,@Min(0) @Max(51200) int unavailableFields,
      @Min(0) @Max(51200) int existingUnverifiedFields,@Min(0) @Max(51200) Integer inactiveFields,@NotNull Boolean overflow,
      @NotNull @AssertFalse Boolean wholeFormComplete,@NotNull @Size(max=256) List<@NotNull @Valid CoverageItem> items,
      // 사용자가 다람쥐 말풍선 등으로 직접 채운 칸(user_filled). 이전 PC 앱은 보내지 않으므로 없으면 0이다.
      @Min(0) @Max(51200) Integer userFilledFields) {
    public Coverage { if(inactiveFields==null)inactiveFields=0; if(userFilledFields==null)userFilledFields=0; }
  }
  public record CoverageItem(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String fieldKey,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String pageKey,
      @NotBlank @Pattern(regexp="e[0-9]{1,4}") String elementRef,@NotNull @Size(max=160) String label,
      @NotBlank @Pattern(regexp="field|file") String kind,@NotNull Boolean required,
      @NotBlank @Pattern(regexp="confirmed|unprocessed|ambiguous|unavailable|existing_unverified|inactive|user_filled") String status,
      @Pattern(regexp="[a-f0-9]{64}") String operationId,@Size(max=160) String materialRef,
      @Pattern(regexp="[a-f0-9]{64}") String triggerOperationId,@Pattern(regexp="[a-f0-9]{64}") String conditionStateSha256,
      @Pattern(regexp="[a-f0-9]{64}") String conditionFieldKey,@Pattern(regexp="aria-controls") String conditionRelation,
      @Pattern(regexp="[a-f0-9]{64}") String conditionTargetStateSha256) {}
  public record MissingRequired(@NotBlank @Pattern(regexp="e[0-9]{1,4}") String elementRef,
      @NotNull @Size(max=160) String label,@NotBlank @Pattern(regexp="field|file") String kind) {}
  public record MismatchedApproved(@NotBlank @Pattern(regexp="e[0-9]{1,4}") String elementRef,
      @NotNull @Size(max=160) String label,@NotBlank @Size(max=160) String materialRef,
      @NotBlank @Pattern(regexp="ambiguous|changed") String reason) {}
  public record PendingUpload(@NotBlank @Pattern(regexp="e[0-9]{1,4}") String elementRef,@NotNull @Size(max=160) String label) {}
  public record UnresolvedFile(@NotBlank @Pattern(regexp="e[0-9]{1,4}") String elementRef,
      @NotNull @Size(max=160) String label,@NotNull Boolean required,@Min(0) @Max(20) int approvedCandidateCount,
      @NotBlank @Pattern(regexp="approved_material_not_matched|no_confirmed_material_match") String reason) {}
  public record Readback(@NotBlank @Pattern(regexp="generic-readback\\.v1") String schemaVersion,
      @NotBlank @Pattern(regexp="verified|partial|needs_review") String status,
      @NotNull @AssertTrue Boolean freshContext,@Min(0) @Max(0) int writeRequests,
      @NotNull @Size(max=200) List<@NotNull @Valid ReadbackField> fields,
      @NotNull @Size(max=200) List<@NotNull @Valid ReadbackFile> files) {}
  public record ReadbackField(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String operationId,
      @NotBlank @Size(max=160) String materialRef,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceSha256,
      @NotBlank @Pattern(regexp="exact_match|missing|ambiguous|mismatch") String status,
      @Pattern(regexp="[a-f0-9]{64}") String stateSha256) {}
  public record ReadbackFile(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String operationId,
      @NotBlank @Size(max=160) String materialRef,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceSha256,
      @NotBlank @Pattern(regexp="bytes_match|display_match|missing|ambiguous|mismatch") String status,
      @NotBlank @Pattern(regexp="bytes|display|none") String verificationLevel) {}
  public record Receipt(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,@NotNull UUID programId,
      @NotNull Map<String,Object> receipt) {}
  public record NetworkRequest(@NotBlank @Pattern(regexp="POST|PUT|PATCH") String method,
      @NotBlank @Size(max=2048) String url,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String bodySha256,
      @Min(1) @Max(85983232) long sizeBytes,@NotBlank @Size(max=100) String contentType) {}
  public record RequestProof(@NotBlank @Pattern(regexp="generic-request\\.v1") String verifier,
      @NotBlank @Pattern(regexp="field_update|file_upload|navigation|draft_save") String effect,
      @NotBlank @Pattern(regexp="e[0-9]{1,4}") String elementRef,
      @Pattern(regexp="[a-f0-9]{64}") String sourceSha256,
      @NotNull @Size(max=180) List<@NotBlank @Pattern(regexp="[a-f0-9]{64}") String> materialHashes,
      @NotNull @AssertTrue Boolean originalPreserved,@NotNull @AssertFalse Boolean finalSubmission,
      @NotNull Boolean draftIntentVerified,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String proofSha256,
      @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
      @Valid ProtocolProof protocol) {}
  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record ProtocolProof(@NotBlank @Pattern(regexp="(?:fairy|mrs)-step\\.v1") String adapter,
      @NotBlank @Pattern(regexp="upload_metadata|upload_bytes|upload_file|draft_save") String stage,
      @NotBlank @Size(max=2048) String pageUrl,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String fieldBindingSha256,
      @Pattern(regexp="[a-f0-9]{64}") String priorResponseSha256,@Pattern(regexp="[a-f0-9]{64}") String issuedUrlSha256,
      @Pattern(regexp="[a-f0-9]{64}") String fileReferenceSha256,@Pattern(regexp="[a-f0-9]{64}") String principalSha256,
      @Pattern(regexp="[a-f0-9]{64}") String beforeFormSha256,@Pattern(regexp="[a-f0-9]{64}") String afterFormSha256,
      @Valid Recovery recovery,Boolean currentDomVerified) {}
  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record Recovery(@NotBlank @Pattern(regexp="(?:fairy|mrs)-prepared-draft-recovery\\.v1") String version,
      @NotNull UUID priorJobId,@NotNull UUID priorProgramId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String previousBaselineSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String currentBaselineSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String principalSha256,
      @NotNull @Size(min=1,max=120) List<@NotNull @Valid RecoveryField> fields,
      @Size(max=2048) String pageUrl) {}
  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record RecoveryField(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String operationId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String receiptSha256,
      @NotBlank @Size(max=160) String materialRef,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String fieldBindingSha256,
      @Pattern(regexp="[a-f0-9]{64}") String fileReferenceSha256,
      @Size(max=40) Map<String,Object> receipt,@Valid RecoveryUploadEvidence uploadEvidence) {}
  public record RecoveryUploadEvidence(@NotBlank @Pattern(regexp="mrs-retained-upload\\.v1") String version,
      @NotBlank @Pattern(regexp="retained_reference_bytes") String verification,
      @NotNull @AssertTrue Boolean prepared,@NotNull @AssertTrue Boolean dispatched,@NotNull @AssertTrue Boolean uploaded,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String currentBytesSha256) {}
  public record RecoveryEvidence(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,@NotNull UUID programId,@NotNull UUID siteSessionId,
      @NotNull @Valid Recovery recovery) {}
  public record ProtocolResponse(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,@NotNull UUID programId,@NotNull UUID leaseId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String operationId,@Min(1) @Max(10000) long sequence,@NotNull UUID siteSessionId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String observationHash,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String pageRevision,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String metadataRequestProofSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String responseSha256,@NotBlank @Size(max=2048) String issuedUrl,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String fileReferenceSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceSha256,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String fieldBindingSha256,
      @Min(200) @Max(299) int responseStatus) {}
  public record RequestAuthorize(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,@NotNull UUID programId,@NotNull UUID leaseId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String operationId,
      @Min(1) @Max(10000) long sequence,@NotNull UUID siteSessionId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String observationHash,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String pageRevision,
      @NotNull @Valid NetworkRequest request,@NotNull @Valid RequestProof proof) {}
}
