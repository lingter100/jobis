package com.jobis.api.formobservation;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/application-form-workspaces")
public class FormWorkspaceController {
  final FormWorkspaceService service;
  public FormWorkspaceController(FormWorkspaceService service){this.service=service;}
  record Target(@NotBlank @Size(max=200) String postingId,@NotBlank @Size(max=200) String positionId){}
  record Capture(boolean currentPositionConfirmed){}
  ResponseEntity<?> ok(Object value){return ResponseEntity.ok().header("Cache-Control","no-store").body(value);}
  @PostMapping ResponseEntity<?> create(@AuthenticationPrincipal AuthenticatedMember member,@Valid @RequestBody Target input){return ok(service.create(member.id(),input.postingId,input.positionId));}
  @GetMapping("/{id}") ResponseEntity<?> get(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id){return ok(service.get(member.id(),id.toString()));}
  @PostMapping("/{id}/open") ResponseEntity<?> open(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id){return ok(service.open(member.id(),id.toString()));}
  @PostMapping("/{id}/screen") ResponseEntity<?> screen(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id){return ok(service.screen(member.id(),id.toString()));}
  @PostMapping("/{id}/command") ResponseEntity<?> command(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@RequestBody Map<String,Object> envelope){return ok(service.command(member.id(),id.toString(),envelope));}
  @PostMapping("/{id}/capture") ResponseEntity<?> capture(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id,@RequestBody Capture input){return ok(service.capture(member.id(),id.toString(),input.currentPositionConfirmed));}
  @PostMapping("/{id}/revoke") ResponseEntity<?> revoke(@AuthenticationPrincipal AuthenticatedMember member,@PathVariable UUID id){return ok(service.revoke(member.id(),id.toString()));}
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<ApiError> failure(FormWorkspaceService.Failure e){return ResponseEntity.status(e.status).body(ApiError.of(e.code,"지원 페이지 연결 상태를 확인해 주세요."));}
}
