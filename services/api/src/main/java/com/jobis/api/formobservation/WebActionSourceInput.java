package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

public final class WebActionSourceInput {
  private WebActionSourceInput() {}
  public record Policy(@NotBlank @Pattern(regexp="source-record-allocation\\.v1") String version,
      @NotBlank @Pattern(regexp="approved_display_order") String defaultOrder,@NotNull @AssertTrue Boolean constraintsFirst) {}
  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record Repeat(@NotBlank @Pattern(regexp="sibling_structure|indexed_names|explicit_add_control") String kind,
      @Pattern(regexp="e[0-9]{1,4}") String addControlRef) {}
  public record Order(@NotBlank @Pattern(regexp="unknown|confirmed_unspecified|explicit_equivalent|explicit_ordered") String mode,
      @NotNull @Size(max=20) List<@NotNull @Size(max=1000) String> evidenceLabels) {}
  public record Coverage(@NotNull Boolean complete,@NotNull @Size(max=20) List<@NotNull @Size(max=100) String> reasons) {}
  public record OccupiedGroup(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceScopeKey,
      @NotNull @Size(min=2,max=64) List<@NotBlank @Pattern(regexp="e[0-9]{1,4}") String> fieldRefs) {}
  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record Group(@NotBlank @Pattern(regexp="source-group-observation\\.v1") String schemaVersion,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceScopeKey,
      @NotNull @Size(min=2,max=64) List<@NotBlank @Pattern(regexp="e[0-9]{1,4}") String> fieldRefs,
      @NotNull @Size(max=1000) String label,@NotNull @Size(max=20) List<@NotNull @Size(max=1000) String> descriptions,
      @NotNull @Valid Repeat repeatEvidence,@NotNull @Valid Order orderConstraint,
      @NotNull @Size(max=64) List<@NotNull @Size(max=1000) String> instructions,@NotNull @Valid Coverage instructionCoverage,
      @Size(max=64) List<@NotNull @Valid OccupiedGroup> otherOccupiedGroups,
      // PC가 이번 작업에서 새로 만든 행의 사이트 기본 선택. 이력의 근거에서만 제외한다.
      @Size(max=64) List<@NotBlank @Pattern(regexp="e[0-9]{1,4}") String> siteDefaultRefs) {
    public Group(String schemaVersion,String sourceScopeKey,List<String> fieldRefs,String label,List<String> descriptions,
        Repeat repeatEvidence,Order orderConstraint,List<String> instructions,Coverage instructionCoverage) {
      this(schemaVersion,sourceScopeKey,fieldRefs,label,descriptions,repeatEvidence,orderConstraint,instructions,instructionCoverage,null,null);
    }
    public Group(String schemaVersion,String sourceScopeKey,List<String> fieldRefs,String label,List<String> descriptions,
        Repeat repeatEvidence,Order orderConstraint,List<String> instructions,Coverage instructionCoverage,List<OccupiedGroup> otherOccupiedGroups) {
      this(schemaVersion,sourceScopeKey,fieldRefs,label,descriptions,repeatEvidence,orderConstraint,instructions,instructionCoverage,otherOccupiedGroups,null);
    }
  }
  public record Allocate(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,@NotNull UUID programId,
      @Min(1) @Max(10000) long sequence,@NotNull UUID siteSessionId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String observationHash,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String pageRevision,@NotNull WebActionInput.Proposal action,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String sourceScopeKey,@NotNull @Valid Group sourceGroupObservation) {}
}
