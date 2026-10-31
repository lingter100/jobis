package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

/** LG 자기소개서 저장 범위만 지원한다. 파일·전체 지원서·최종 제출 권한은 없다. */
public final class DraftApprovalInput {
  private DraftApprovalInput() {}
  public record Field(@NotBlank @Pattern(regexp="question-[1-9][0-9]{0,3}") String key,
      @NotBlank @Pattern(regexp="TEXT") String kind,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sha256) {}
  public record Manifest(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String principalSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String targetSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String formSha256,@NotBlank @Pattern(regexp="draft") String state,
      @NotNull @Size(min=1,max=30) List<@NotNull @Valid Field> fields) {}
  public record Question(@NotBlank @Pattern(regexp="question-[1-9][0-9]{0,3}") String key,
      @NotBlank @Size(max=10000) String label,@PositiveOrZero @Max(100000) Integer minLength,
      @PositiveOrZero @Max(100000) Integer maxLength) {}
  public record Prepare(@NotNull UUID id,@NotBlank @Size(max=19) String expectedOwnerId,@NotNull UUID inputJobId,
      @NotBlank @Pattern(regexp="lg-introduces\\.v1") String adapterId,
      @NotBlank @Pattern(regexp="[1-9][0-9]{0,9}") String sectorId,
      @NotNull @Valid Manifest before,@NotNull @Size(min=1,max=30) List<@NotNull @Valid Question> questions) {}
  public record Binding(@NotBlank @Pattern(regexp="question-[1-9][0-9]{0,3}") String key,
      @NotBlank @Size(max=100) String materialRef) {}
  public record Approve(@NotBlank @Size(max=19) String expectedOwnerId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String preparationHash,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String previewHash,
      @NotNull @Valid MaterialPreviewService.Input selection,
      @NotNull @Size(min=1,max=30) List<@NotNull @Valid Binding> bindings,@NotNull @AssertTrue Boolean allowSave) {}
  public record Consume(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String approvalHash) {}
  public record Lease(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String consumeToken) {}
  public record Result(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String consumeToken,
      @NotBlank @Pattern(regexp="saved_verified|needs_review") String status,
      @Pattern(regexp="PC_DRAFT_[A-Z_]{1,50}") String reason,@NotNull Boolean writeAttempted,
      @Min(0) @Max(30) int fieldsVerified,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String approvalSha256,
      @Pattern(regexp="[a-f0-9]{64}") String manifestSha256,@NotNull @AssertFalse Boolean submissionAuthorized) {}
}
