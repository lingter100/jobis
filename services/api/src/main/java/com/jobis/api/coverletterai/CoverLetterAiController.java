package com.jobis.api.coverletterai;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/cover-letter-ai")
public class CoverLetterAiController {
  private final CoverLetterAiService service;

  public CoverLetterAiController(CoverLetterAiService service) {
    this.service = service;
  }

  @PostMapping("/suggestions")
  ResponseEntity<CoverLetterAiResult> generate(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody CoverLetterAiInput input) {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(service.generate(member.id(), input));
  }

  @ExceptionHandler(CoverLetterAiException.class)
  ResponseEntity<ApiError> coverLetterAiError(CoverLetterAiException error) {
    return ResponseEntity.status(error.status())
        .cacheControl(CacheControl.noStore())
        .body(ApiError.of(error.code(), error.getMessage()));
  }
}
