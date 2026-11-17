package com.jobis.api.formobservation;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** 웹의 기존 회원 인증·CSRF를 그대로 사용한다. */
@RestController
public class PcQuestionController {
  private final PcQuestionService service;
  public PcQuestionController(PcQuestionService service){this.service=service;}
  record Approval(String connectionCode){}
  record Label(String label){}
  @GetMapping("/api/v1/application-form-workspaces/{app}/pc-jobs/latest") ResponseEntity<?> latest(@AuthenticationPrincipal AuthenticatedMember owner,@PathVariable UUID app){return ok(service.latest(owner.id(),app.toString()));}
  record Enqueue(UUID deviceId,boolean includeAuthenticated,Boolean forceRefresh){}
  private ResponseEntity<?> ok(Object value){return ResponseEntity.ok().header("Cache-Control","no-store").body(value);}
  @GetMapping("/api/v1/pc-question-devices") ResponseEntity<?> list(@AuthenticationPrincipal AuthenticatedMember owner){return ok(service.list(owner.id()));}
  @PostMapping("/api/v1/pc-question-devices/approve") ResponseEntity<?> approve(@AuthenticationPrincipal AuthenticatedMember owner,@RequestBody Approval value){return ok(service.approve(owner.id(),value.connectionCode()));}
  @PostMapping("/api/v1/pc-question-devices/{device}/label") ResponseEntity<?> rename(@AuthenticationPrincipal AuthenticatedMember owner,@PathVariable UUID device,@RequestBody Label value){return ok(service.rename(owner.id(),device.toString(),value.label()));}
  @PostMapping("/api/v1/pc-question-devices/{device}/revoke") ResponseEntity<?> revoke(@AuthenticationPrincipal AuthenticatedMember owner,@PathVariable UUID device){service.revoke(owner.id(),device.toString());return ok(java.util.Map.of("revoked",true));}
  @PostMapping("/api/v1/application-form-workspaces/{app}/pc-jobs") ResponseEntity<?> enqueue(@AuthenticationPrincipal AuthenticatedMember owner,@PathVariable UUID app,@RequestBody Enqueue value){
    return ok(service.enqueue(owner.id(),app.toString(),value.deviceId()==null?null:value.deviceId().toString(),value.includeAuthenticated(),Boolean.TRUE.equals(value.forceRefresh())));}
  @GetMapping("/api/v1/application-form-workspaces/{app}/pc-jobs/{job}") ResponseEntity<?> get(@AuthenticationPrincipal AuthenticatedMember owner,@PathVariable UUID app,@PathVariable UUID job){return ok(service.view(owner.id(),app.toString(),job.toString()));}
  @PostMapping("/api/v1/application-form-workspaces/{app}/pc-jobs/{job}/cancel") ResponseEntity<?> cancel(@AuthenticationPrincipal AuthenticatedMember owner,@PathVariable UUID app,@PathVariable UUID job){service.cancel(owner.id(),app.toString(),job.toString());return ok(java.util.Map.of("cancelled",true));}
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<ApiError> failure(FormWorkspaceService.Failure e){return ResponseEntity.status(e.status).header("Cache-Control","no-store").body(ApiError.of(e.code,"PC 연결과 문항 작업 상태를 확인해 주세요."));}
}
