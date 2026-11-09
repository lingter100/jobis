package com.jobis.api.formobservation;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** 기존 웹의 로그인·CSRF 승인 흐름을 연장한다. 기기 토큰만으로 자료 범위를 승인하지 못한다. */
@RestController
@RequestMapping("/api/v1/automation-input/jobs/{job}/action-program")
public class WebActionProgramController {
  private final WebActionProgramService service;
  public WebActionProgramController(WebActionProgramService service){this.service=service;}
  @GetMapping ResponseEntity<?> get(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID job) {
    return ResponseEntity.ok().header("Cache-Control","private, no-store").body(service.webState(member.id(),job.toString()));
  }
  @PostMapping ResponseEntity<?> approve(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID job,
      @Valid @RequestBody WebActionProgramInput.Create input) {
    return ResponseEntity.ok().header("Cache-Control","private, no-store").body(service.approve(member.id(),job.toString(),input));
  }
  @DeleteMapping ResponseEntity<?> revoke(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID job,@RequestParam String expectedOwnerId) {
    service.revoke(member.id(),job.toString(),expectedOwnerId);return ResponseEntity.noContent().build();
  }
  @PostMapping("/renew") ResponseEntity<?> renew(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID job,
      @Valid @RequestBody WebActionProgramInput.Renew input) {
    return ResponseEntity.ok().header("Cache-Control","private, no-store").body(service.renew(member.id(),job.toString(),input));
  }
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<?> failure(FormWorkspaceService.Failure e) {
    return ResponseEntity.status(e.status).header("Cache-Control","private, no-store").body(ApiError.of(e.code,"선택 자료와 현재 공고·PC 연결을 다시 확인해 주세요."));
  }
}
