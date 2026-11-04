package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

/** 검증한 사이트 제공자만 허용하며 최종 제출 권한은 없다. 파일 바이트와 참조 확인을 구분한다. */
public final class DraftApprovalInput {
  private DraftApprovalInput() {}
  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record Field(@NotBlank @Pattern(regexp="question-[1-9][0-9]{0,12}|file-resume|file-cover-letter|mrs-[a-f0-9]{24}|fairy-[a-f0-9]{24}") String key,
      @NotBlank @Pattern(regexp="TEXT|FILE_REFERENCE") String kind,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sha256,
      @PositiveOrZero @Max(10485760) Long size,@Pattern(regexp="[a-f0-9]{64}") String siteSelectionSha256) {
    public Field(String key,String kind,String sha256,Long size){this(key,kind,sha256,size,null);}
  }
  public record Manifest(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String principalSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String targetSha256,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String formSha256,@NotBlank @Pattern(regexp="draft") String state,
      @NotNull @Size(min=1,max=30) List<@NotNull @Valid Field> fields) {}
  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record Question(@NotBlank @Pattern(regexp="question-[1-9][0-9]{0,12}|file-resume|file-cover-letter|mrs-[a-f0-9]{24}|fairy-[a-f0-9]{24}") String key,
      @NotBlank @Size(max=10000) String label,@PositiveOrZero @Max(100000) Integer minLength,
      @PositiveOrZero @Max(100000) Integer maxLength,
      @Pattern(regexp="TEXT|FILE_REFERENCE") String kind,@Pattern(regexp="RESUME|COVER_LETTER|TRANSCRIPT|GRADUATION|PHOTO|EMPLOYMENT_PROOF|CERTIFICATE") String purpose,
      @Pattern(regexp="[a-f0-9]{64}") String sourceSha256,@Pattern(regexp="[a-f0-9]{64}") String referenceSha256,
      @Positive @Max(10485760) Long size,@Pattern(regexp="[a-f0-9]{64}") String siteSelectionSha256) {
    public Question(String key,String label,Integer minLength,Integer maxLength,String kind,String purpose,String sourceSha256,String referenceSha256,Long size){this(key,label,minLength,maxLength,kind,purpose,sourceSha256,referenceSha256,size,null);}
  }
  public record RecoveredField(@NotBlank @Pattern(regexp="fairy-[a-f0-9]{24}") String key,
      @NotBlank @Size(max=100) String materialRef,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sha256) {}
  public record Recovery(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceHash,
      @NotNull @Size(min=1,max=30) List<@NotNull @Valid RecoveredField> fields) {}
  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record Prepare(@NotNull UUID id,@NotBlank @Size(max=19) String expectedOwnerId,@NotNull UUID inputJobId,
      @NotBlank @Pattern(regexp="lg-introduces\\.v1|autoever-application\\.v1|mrs-step\\.v1|fairy-step\\.v1") String adapterId,
      @NotBlank @Pattern(regexp="[1-9][0-9]{0,9}") String sectorId,
      @NotNull @Valid Manifest before,@NotNull @Size(min=1,max=30) List<@NotNull @Valid Question> questions,@Valid Recovery recovery) {
    public Prepare(UUID id,String expectedOwnerId,UUID inputJobId,String adapterId,String sectorId,Manifest before,List<Question> questions){this(id,expectedOwnerId,inputJobId,adapterId,sectorId,before,questions,null);}
  }
  public record Binding(@NotBlank @Pattern(regexp="question-[1-9][0-9]{0,12}|file-resume|file-cover-letter|mrs-[a-f0-9]{24}|fairy-[a-f0-9]{24}") String key,
      @NotBlank @Size(max=100) String materialRef) {}
  public record Approve(@NotBlank @Size(max=19) String expectedOwnerId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String preparationHash,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String previewHash,
      @NotNull @Valid MaterialPreviewService.Input selection,
      @NotNull @Size(min=1,max=30) List<@NotNull @Valid Binding> bindings,@NotNull @AssertTrue Boolean allowSave) {}
  public record Consume(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String approvalHash) {}
  public record Lease(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String consumeToken) {}
  public record Result(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String consumeToken,
      @NotBlank @Pattern(regexp="saved_verified|saved_reference_verified|needs_review") String status,
      @Pattern(regexp="PC_DRAFT_[A-Z_]{1,50}") String reason,@NotNull Boolean writeAttempted,
      @Min(0) @Max(30) int fieldsVerified,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String approvalSha256,
      @Pattern(regexp="[a-f0-9]{64}") String manifestSha256,@NotNull @AssertFalse Boolean submissionAuthorized) {}
}
