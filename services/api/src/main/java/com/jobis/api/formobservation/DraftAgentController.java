package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** 연결된 해당 PC만 승인된 원문을 한 번 받아 실행한다. */
@RestController
@RequestMapping("/api/v1/pc-question-agent/devices/{device}/input/drafts")
public class DraftAgentController {
  private final DraftApprovalService service;
  private final DraftRecheckService rechecks;
  public DraftAgentController(DraftApprovalService service,DraftRecheckService rechecks) { this.service=service;this.rechecks=rechecks; }
  private String token(String auth) { if(auth==null||!auth.startsWith("Bearer "))throw new FormWorkspaceService.Failure(401,"PC_DEVICE_AUTH_REQUIRED");return auth.substring(7); }
  private ResponseEntity<?> ok(Object body) { return ResponseEntity.ok().header("Cache-Control","private, no-store").body(body); }
  @GetMapping ResponseEntity<?> poll(@PathVariable UUID device,@RequestHeader(value="Authorization",required=false) String auth) { return ok(service.poll(device.toString(),token(auth))); }
  @GetMapping("/recovery-source/{job}") ResponseEntity<?> recoverySource(@PathVariable UUID device,@PathVariable UUID job,@RequestHeader(value="Authorization",required=false) String auth) {return ok(service.recoverySource(device.toString(),token(auth),job.toString()));}
  @PostMapping ResponseEntity<?> prepare(@PathVariable UUID device,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody DraftApprovalInput.Prepare input) { return ok(service.prepare(device.toString(),token(auth),input)); }
  @PostMapping("/{id}/consume") ResponseEntity<?> consume(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody DraftApprovalInput.Consume input) { return ok(service.consume(device.toString(),token(auth),id.toString(),input)); }
  @PostMapping("/{id}/check") ResponseEntity<?> check(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody DraftApprovalInput.Lease input) { return ok(service.check(device.toString(),token(auth),id.toString(),input)); }
  @PostMapping("/{id}/result") ResponseEntity<?> result(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody DraftApprovalInput.Result input) { return ok(service.result(device.toString(),token(auth),id.toString(),input)); }
  @PostMapping("/rechecks/claim") ResponseEntity<?> claimRecheck(@PathVariable UUID device,@RequestHeader(value="Authorization",required=false) String auth) { return ok(rechecks.claim(device.toString(),token(auth))); }
  @PostMapping("/rechecks/{id}/check") ResponseEntity<?> checkRecheck(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody DraftRecheckInput.Lease input) { return ok(rechecks.check(device.toString(),token(auth),id.toString(),input)); }
  @PostMapping("/rechecks/{id}/result") ResponseEntity<?> recheckResult(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody DraftRecheckInput.Result input) { return ok(rechecks.result(device.toString(),token(auth),id.toString(),input)); }
}
