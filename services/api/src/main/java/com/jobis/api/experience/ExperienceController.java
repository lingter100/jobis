package com.jobis.api.experience;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/experiences")
public class ExperienceController {
  private final ExperienceService service;

  public ExperienceController(ExperienceService service) {
    this.service = service;
  }

  @GetMapping
  List<ExperienceView> list(@AuthenticationPrincipal AuthenticatedMember member) {
    return service.list(member.id());
  }

  @GetMapping("/{id}")
  ExperienceView get(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable UUID id) {
    return service.get(member.id(), id.toString());
  }

  @PostMapping
  ExperienceView create(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody ExperienceInput input) {
    return service.create(member.id(), input);
  }

  @PatchMapping("/{id}")
  ExperienceView update(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable UUID id,
      @Valid @RequestBody ExperienceInput input) {
    return service.update(member.id(), id, input);
  }

  @DeleteMapping("/{id}")
  ResponseEntity<Void> delete(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable UUID id,
      @RequestParam long revision) {
    service.delete(member.id(), id, revision);
    return ResponseEntity.noContent().build();
  }

  @ExceptionHandler(ExperienceException.class)
  ResponseEntity<ApiError> experienceError(ExperienceException error) {
    return ResponseEntity.status(error.getStatus())
        .body(ApiError.of(error.getCode(), error.getMessage()));
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  ResponseEntity<ApiError> duplicate() {
    return ResponseEntity.status(409)
        .body(ApiError.of("EXPERIENCE_CONFLICT", "중복된 경험 또는 기술이 있습니다. 목록과 입력을 확인해 주세요."));
  }
}
