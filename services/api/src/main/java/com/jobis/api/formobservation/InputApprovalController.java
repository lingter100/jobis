package com.jobis.api.formobservation;

import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** 회원 세션과 CSRF 검증을 거친 명시적 필드별 승인. */
@RestController
@RequestMapping("/api/v1/automation-input")
public class InputApprovalController {
  private final InputApprovalService service;
  private final MaterialSuggestionService suggestions;
  public InputApprovalController(InputApprovalService service,MaterialSuggestionService suggestions) { this.service=service;this.suggestions=suggestions; }
  private ResponseEntity<?> ok(Object value) { return ResponseEntity.ok().header("Cache-Control","private, no-store").body(value); }
  @GetMapping("/observations") ResponseEntity<?> observations(@AuthenticationPrincipal AuthenticatedMember member) { return ok(service.observations(member.id())); }
  @GetMapping("/observations/{id}") ResponseEntity<?> observation(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id) { return ok(service.getObservation(member.id(),id.toString())); }
  @PostMapping("/approvals") ResponseEntity<?> approve(@AuthenticationPrincipal AuthenticatedMember member,@Valid @RequestBody InputApprovalInput.Approval input) { return ok(service.approve(member.id(),input)); }
  @PostMapping("/suggestions") ResponseEntity<?> suggest(@AuthenticationPrincipal AuthenticatedMember member,@Valid @RequestBody InputApprovalInput.Suggestion input) {return ok(suggestions.suggest(member.id(),input));}
  @GetMapping("/approvals") ResponseEntity<?> approvals(@AuthenticationPrincipal AuthenticatedMember member) { return ok(service.approvals(member.id())); }
  @GetMapping("/approvals/{id}") ResponseEntity<?> get(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id) { return ok(service.getApproval(member.id(),id.toString())); }
  @DeleteMapping("/approvals/{id}") ResponseEntity<?> revoke(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@RequestParam String expectedOwnerId) {
    service.revoke(member.id(),id.toString(),expectedOwnerId);return ok(java.util.Map.of("revoked",true));
  }
}
