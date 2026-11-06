package com.jobis.api.formobservation;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/automation-input/jobs/{job}/action-rechecks")
public class WebActionRecheckController {
  private final WebActionRecheckService service;
  public WebActionRecheckController(WebActionRecheckService service){this.service=service;}
  @PostMapping ResponseEntity<?> request(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID job,@Valid @RequestBody WebActionRecheckInput.Request input){return ResponseEntity.ok().header("Cache-Control","private, no-store").body(service.request(member.id(),job.toString(),input));}
  @DeleteMapping("/{id}") ResponseEntity<?> cancel(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID job,@PathVariable UUID id,@RequestParam String expectedOwnerId){return ResponseEntity.ok().header("Cache-Control","private, no-store").body(service.cancel(member.id(),job.toString(),id.toString(),expectedOwnerId));}
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<?> failure(FormWorkspaceService.Failure e){return ResponseEntity.status(e.status).header("Cache-Control","private, no-store").body(ApiError.of(e.code,"기존 입력을 반복하지 않고 PC 연결과 재조회 상태를 확인해 주세요."));}
}
