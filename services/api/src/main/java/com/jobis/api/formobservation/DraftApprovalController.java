package com.jobis.api.formobservation;

import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** 회원 세션·CSRF로 임시저장을 별도 승인한다. 최종 제출은 지원하지 않는다. */
@RestController
@RequestMapping("/api/v1/automation-drafts")
public class DraftApprovalController {
  private final DraftApprovalService service;
  private final DraftRecheckService rechecks;
  private final DraftContinuationService continuation;
  public DraftApprovalController(DraftApprovalService service,DraftRecheckService rechecks,DraftContinuationService continuation) { this.service=service;this.rechecks=rechecks;this.continuation=continuation; }
  private ResponseEntity<?> ok(Object body) { return ResponseEntity.ok().header("Cache-Control","private, no-store").body(body); }
  @GetMapping ResponseEntity<?> list(@AuthenticationPrincipal AuthenticatedMember member) { return ok(service.list(member.id())); }
  @GetMapping("/{id}") ResponseEntity<?> get(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id) { return ok(service.get(member.id(),id.toString())); }
  @PostMapping("/{id}/approve") ResponseEntity<?> approve(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@Valid @RequestBody DraftApprovalInput.Approve input) { return ok(service.approve(member.id(),id.toString(),input)); }
  @DeleteMapping("/{id}") ResponseEntity<?> revoke(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@RequestParam String expectedOwnerId) { return ok(service.revoke(member.id(),id.toString(),expectedOwnerId)); }
  @PostMapping("/{id}/rechecks") ResponseEntity<?> recheck(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@Valid @RequestBody DraftRecheckInput.Request input) { return ok(rechecks.request(member.id(),id.toString(),input)); }
  @PostMapping("/{id}/next-step") ResponseEntity<?> nextStep(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@Valid @RequestBody DraftContinuationService.Request input) { return ok(continuation.next(member.id(),id.toString(),input)); }
  @DeleteMapping("/{id}/rechecks/{recheckId}") ResponseEntity<?> cancelRecheck(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@PathVariable UUID recheckId,@RequestParam String expectedOwnerId) { return ok(rechecks.cancel(member.id(),id.toString(),recheckId.toString(),expectedOwnerId)); }
}
