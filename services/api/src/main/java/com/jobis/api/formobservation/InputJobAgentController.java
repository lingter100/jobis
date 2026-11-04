package com.jobis.api.formobservation;

import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/pc-question-agent/devices/{device}/input/jobs")
public class InputJobAgentController {
  private final InputJobService service;
  public InputJobAgentController(InputJobService service) { this.service=service; }
  private String token(String value) { if(value==null||!value.startsWith("Bearer "))throw new FormWorkspaceService.Failure(401,"PC_DEVICE_AUTH_REQUIRED");return value.substring(7); }
  private ResponseEntity<?> ok(Object body) { return ResponseEntity.ok().header("Cache-Control","no-store").body(body); }
  @PostMapping("/claim") ResponseEntity<?> claim(@PathVariable UUID device,@RequestHeader(value="Authorization",required=false) String auth,
      @RequestHeader(value="X-Jobis-Capabilities",required=false) String capabilities) {
    return ok(service.claim(device.toString(),token(auth),WebActionProgramInput.supportsGeneric(capabilities)));
  }
  @PostMapping("/{id}/heartbeat") ResponseEntity<?> heartbeat(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputJobInput.Lease input) { return ok(service.heartbeat(device.toString(),token(auth),id.toString(),input)); }
  @PostMapping("/{id}/auth-required") ResponseEntity<?> authRequired(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputJobInput.Lease input) { return ok(service.authentication(device.toString(),token(auth),id.toString(),input,true)); }
  @PostMapping("/{id}/auth-resumed") ResponseEntity<?> authResumed(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputJobInput.Lease input) { return ok(service.authentication(device.toString(),token(auth),id.toString(),input,false)); }
  @PostMapping("/{id}/observed") ResponseEntity<?> observed(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputJobInput.Observed input) { return ok(service.observed(device.toString(),token(auth),id.toString(),input)); }
  @PostMapping("/{id}/begin") ResponseEntity<?> begin(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputJobInput.Begin input) { return ok(service.begin(device.toString(),token(auth),id.toString(),input)); }
  @PostMapping("/{id}/reobserve") ResponseEntity<?> reobserve(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputJobInput.Reobserve input) { return ok(service.reobserve(device.toString(),token(auth),id.toString(),input)); }
  @PostMapping("/{id}/result") ResponseEntity<?> result(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputJobInput.Result input) { return ok(service.result(device.toString(),token(auth),id.toString(),input)); }
  @PostMapping("/{id}/failed") ResponseEntity<?> fail(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputJobInput.Failed input) { return ok(service.fail(device.toString(),token(auth),id.toString(),input)); }
}
