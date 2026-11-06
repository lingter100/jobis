package com.jobis.api.formobservation;

import com.jobis.api.careermaterial.MaterialInput.Category;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

/** 실행 코드를 받지 않는다. 실제 DOM 참조는 해당 PC의 관찰 세션 안에만 존재한다. */
public final class InputApprovalInput {
  private InputApprovalInput() {}
  public enum Kind { TEXT, FILE, SELECT, RADIO }
  public enum LengthUnit { UTF16, CODE_POINT, UTF8_BYTE }
  public enum Navigation { NEXT, ADD_ROW }
  public enum ControlType { INPUT, TEXTAREA, EDITOR }
  public record Control(@NotBlank @Pattern(regexp="[a-zA-Z0-9_-]{1,80}") String ref,
      @NotNull Navigation action, @NotBlank @Size(max=100) String label) {
    @AssertTrue @com.fasterxml.jackson.annotation.JsonIgnore
    public boolean isLabelConsistent() {
      return action!=null&&label!=null&&(action==Navigation.NEXT
          ? label.matches("다음|다음 단계|Next") : label.matches("(학력(?: (?:고등학교|대학교|대학원))?|경력|자격증|어학|활동|수상|교육|프로젝트) 추가"));
    }
  }
  public record Option(@NotBlank @Pattern(regexp="o[0-9]{1,3}") String ref,
      @NotNull @Size(max=500) String label, boolean disabled) {}
  public record Field(
      @NotBlank @Pattern(regexp="[a-zA-Z0-9_-]{1,80}") String ref,
      @NotNull Kind kind, @NotBlank @Size(max=10000) String label,
      boolean required, @PositiveOrZero @Max(1000000) Integer maxLength,
      LengthUnit lengthUnit, Category filePurpose,
      @NotNull @Size(max=20) List<@NotBlank @Pattern(regexp="(?:\\.[a-zA-Z0-9]{1,12}|[a-zA-Z0-9.+-]+/(?:[a-zA-Z0-9.+-]+|\\*))") String> accept,
      @Positive @Max(104857600) Long maxBytes,
      @Size(max=100) List<@NotNull @Valid Option> options, ControlType controlType) {
    public Field { if(options==null)options=List.of(); }
  }
  public record Observation(
      @NotNull UUID id, @NotBlank @Size(max=19) String expectedOwnerId,
      @NotBlank @Size(max=200) String postingId, @NotBlank @Size(max=200) String positionId,
      @NotBlank @Size(max=2048) String pageUrl, @NotNull UUID siteSessionId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String pageRevision,
      @NotNull @Size(min=1,max=100) List<@NotNull @Valid Field> fields,
      @Size(max=10) List<@NotNull @Valid Control> controls) {
    public Observation { if(controls==null)controls=List.of(); }
  }
  public record Binding(
      @NotBlank @Pattern(regexp="[a-zA-Z0-9_-]{1,80}") String fieldRef,
      @NotBlank @Size(max=100) String materialRef) {}
  public record Approval(
      @NotNull UUID id, @NotBlank @Size(max=19) String expectedOwnerId,
      @NotNull UUID observationId, @NotBlank @Pattern(regexp="[a-f0-9]{64}") String observationHash,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String previewHash,
      @NotNull @Valid MaterialPreviewService.Input selection,
      @NotNull @Size(max=80) List<@NotNull @Valid Binding> bindings,
      @Pattern(regexp="[a-zA-Z0-9_-]{1,80}") String navigationRef) {}
  public record Resolve(
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String observationHash,
      @NotNull UUID siteSessionId,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String pageRevision,
      @NotBlank @Pattern(regexp="[a-zA-Z0-9_-]{1,80}") String fieldRef) {}
  public record Suggestion(@NotBlank @Size(max=19) String expectedOwnerId,
      @NotNull UUID observationId,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String observationHash,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String previewHash,
      @NotNull @Valid MaterialPreviewService.Input selection,
      @NotNull @Size(min=1,max=8) List<@NotBlank @Pattern(regexp="[a-zA-Z0-9_-]{1,80}") String> fieldRefs) {}
}
