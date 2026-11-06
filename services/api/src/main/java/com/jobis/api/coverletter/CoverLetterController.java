package com.jobis.api.coverletter;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/cover-letters")
public class CoverLetterController {
  private final CoverLetterService service;
  public CoverLetterController(CoverLetterService service) { this.service = service; }

  @ModelAttribute
  void privateResponse(HttpServletResponse response) { response.setHeader("Cache-Control", "private, no-store"); }

  @GetMapping
  List<CoverLetterView.Summary> list(@AuthenticationPrincipal AuthenticatedMember member) { return service.list(member.id()); }

  @GetMapping("/{id}")
  CoverLetterView get(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable UUID id) { return service.get(member.id(), id); }

  @PostMapping
  ResponseEntity<CoverLetterView> create(@AuthenticationPrincipal AuthenticatedMember member, @Valid @RequestBody CoverLetterInput input) {
    return ResponseEntity.status(201).body(service.create(member.id(), input));
  }

  @PatchMapping("/{id}")
  CoverLetterView update(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable UUID id, @Valid @RequestBody CoverLetterInput input) {
    return service.update(member.id(), id, input);
  }

  @DeleteMapping("/{id}")
  ResponseEntity<Void> delete(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable UUID id, @RequestParam long revision, @RequestParam String expectedOwnerId) {
    service.delete(member.id(), id, revision, expectedOwnerId);
    return ResponseEntity.noContent().build();
  }

  @ExceptionHandler(CoverLetterService.Failure.class)
  ResponseEntity<ApiError> failure(CoverLetterService.Failure e) {
    return ResponseEntity.status(e.status).body(ApiError.of(e.code, e.getMessage()));
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  ResponseEntity<ApiError> conflict() { return failure(CoverLetterService.conflict()); }

  @ExceptionHandler(DataAccessException.class)
  ResponseEntity<ApiError> unavailable() {
    return ResponseEntity.status(503).body(ApiError.of("COVER_LETTER_UNAVAILABLE", "저장소에 연결할 수 없습니다. 작성 내용을 보관하고 다시 확인해 주세요."));
  }
}
