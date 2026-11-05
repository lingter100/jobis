package com.jobis.api.formobservation;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.Locale;
import java.util.UUID;

/** 범용 관찰 계약. DOM ref는 이번 관찰에만 유효하며 버튼 이름으로 실행권을 만들지 않는다. */
public final class WebActionInput {
  private WebActionInput() {}
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Element(
      @NotBlank @Pattern(regexp="e[0-9]{1,4}") String ref,
      @NotBlank @Pattern(regexp="[a-z][a-z0-9-]{0,31}") String tag,
      @NotNull @Size(max=64) String role,@NotNull @Size(max=1000) String name,
      @Size(max=40) String type,@Size(max=1000) String value,Boolean valuePresent,
      @Pattern(regexp="[a-f0-9]{64}") String stateSha256,@Size(max=1000) String context,
      @Pattern(regexp="true|false") String expanded,Boolean readonly,Boolean required,Boolean checked,
      @Size(max=256) List<@NotNull @Size(max=300) String> options,
      @Size(max=256) List<@NotNull @Size(max=300) String> selected,
      @JsonProperty("max_length") @Min(0) @Max(1000000) Integer maxLength,
      @Size(max=100) List<@NotNull @Size(max=200) String> accept,Boolean multiple,Boolean disabled,
      @Size(max=100) String min,@Size(max=100) String max,@Size(max=100) String step,
      @Size(max=1000) String pattern,@Min(0) @Max(1000000) Integer minLength,
      @Size(max=20) List<@NotNull @Valid Limit> limits,@Size(max=256) List<@NotNull @Min(0) @Max(255) Integer> disabledOptions) {}
  public record Limit(@NotBlank @Pattern(regexp="UTF16|UTF8_BYTE|UNSUPPORTED_WORD") String unit,
      @Min(0) @Max(1000000) int max,@NotBlank @Pattern(regexp="native|displayed") String basis) {}
  public record Request(
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String leaseToken,
      @NotBlank @Pattern(regexp="[0-9]{1,19}") String expectedOwnerId,
      @NotNull UUID siteSessionId,@NotBlank @Size(max=255) String pageOrigin,
      @NotBlank @Pattern(regexp="[a-f0-9]{64}") String pageRevision,
      @Min(1) @Max(10000) long sequence,
      UUID anchorObservationId,@Pattern(regexp="[a-f0-9]{64}") String anchorObservationHash,
      @Pattern(regexp="[a-f0-9]{64}") String anchorPageRevision,
      @NotBlank @Size(max=4000) String goal,
      @NotNull @Size(max=20) List<@NotNull @Size(max=2000) String> history,
      @NotNull @Size(min=1,max=256) List<@NotNull @Valid Element> elements,@Valid ExecutionState executionState) {}
  public record ExecutionState(@NotBlank @Pattern(regexp="not_requested|requested|acknowledged") String saveStatus,
      @NotBlank @Pattern(regexp="not_checked|verified|partial|needs_review") String readbackStatus) {}
  public record Proposal(String action,String element_ref) {}
  public record Response(String contractVersion,String jobId,long sequence,UUID siteSessionId,
      String pageRevision,String observationHash,String modelRef,Proposal suggestion,
      boolean inputAuthorized,boolean submissionAuthorized,Map<String,Object> target,List<Map<String,Object>> approvedMaterials) {}
  static String origin(String value,boolean originOnly) {
    return origin(value,originOnly,false);
  }
  /** 브라우저의 현재 페이지 식별자만 fragment를 허용한다. 전송 URL·origin 헤더용이 아니다. */
  static String pageOrigin(String value) {
    return origin(value,false,true);
  }
  private static String origin(String value,boolean originOnly,boolean allowFragment) {
    try {
      var uri=URI.create(value);var host=uri.getHost();
      if(!"https".equals(uri.getScheme()) || host==null || uri.getUserInfo()!=null || !allowFragment&&uri.getFragment()!=null
          || uri.getPort()!=-1&&uri.getPort()!=443 || !host.contains(".") || host.matches("[0-9.]+")
          || !host.matches("[A-Za-z0-9.-]+") || host.endsWith(".localhost") || host.endsWith(".local")
          || host.endsWith(".internal") || originOnly&&(!uri.getRawPath().isEmpty()||uri.getRawQuery()!=null))
        throw new IllegalArgumentException();
      return "https://"+host.toLowerCase(Locale.ROOT);
    } catch(IllegalArgumentException | NullPointerException e) {
      throw new FormWorkspaceService.Failure(422,"WEB_ACTION_ORIGIN_INVALID");
    }
  }
}
