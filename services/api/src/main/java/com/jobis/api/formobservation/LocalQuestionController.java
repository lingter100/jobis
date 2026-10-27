package com.jobis.api.formobservation;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/application-form-workspaces/{id}/local-questions")
public class LocalQuestionController {
  private final LocalQuestionService service;
  public LocalQuestionController(LocalQuestionService service){this.service=service;}
  @PostMapping("/requests") ResponseEntity<?> request(@AuthenticationPrincipal AuthenticatedMember owner,@PathVariable UUID id){
    return ResponseEntity.ok().header("Cache-Control","no-store").body(service.request(owner.id(),id.toString()));}
  @PostMapping("/requests/{request}/result") ResponseEntity<?> result(@AuthenticationPrincipal AuthenticatedMember owner,@PathVariable UUID id,@PathVariable UUID request,@RequestBody byte[] input){
    return ResponseEntity.ok().header("Cache-Control","no-store").body(service.result(owner.id(),id.toString(),request.toString(),input));}
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<ApiError> failure(FormWorkspaceService.Failure e){
    return ResponseEntity.status(e.status).body(ApiError.of(e.code,"문항 확인 요청 상태를 확인해 주세요."));}
}
