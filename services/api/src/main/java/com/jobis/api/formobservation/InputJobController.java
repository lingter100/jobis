package com.jobis.api.formobservation;

import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/automation-input/jobs")
public class InputJobController {
  private final InputJobService service;
  public InputJobController(InputJobService service) { this.service=service; }
  private ResponseEntity<?> ok(Object body) { return ResponseEntity.ok().header("Cache-Control","private, no-store").body(body); }
  @PostMapping ResponseEntity<?> create(@AuthenticationPrincipal AuthenticatedMember member,@Valid @RequestBody InputJobInput.Create input) { return ok(service.create(member.id(),input)); }
  @GetMapping ResponseEntity<?> list(@AuthenticationPrincipal AuthenticatedMember member) { return ok(service.list(member.id())); }
  @GetMapping("/{id}") ResponseEntity<?> get(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id) { return ok(service.get(member.id(),id.toString())); }
  @PostMapping("/{id}/start") ResponseEntity<?> start(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@Valid @RequestBody InputJobInput.Start input) { return ok(service.start(member.id(),id.toString(),input)); }
  @PostMapping("/{id}/close") ResponseEntity<?> close(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@Valid @RequestBody InputJobInput.Close input) { return ok(service.close(member.id(),id.toString(),input)); }
  @DeleteMapping("/{id}") ResponseEntity<?> cancel(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@RequestParam String expectedOwnerId) { return ok(service.cancel(member.id(),id.toString(),expectedOwnerId)); }
}
