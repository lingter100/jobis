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
@RequestMapping("/api/v1/application-form-checks")
public class FormCheckController {
  private final FormCheckService service;
  public FormCheckController(FormCheckService service) { this.service=service; }
  record Input(@NotBlank @Size(max=300) String applicationUrl, @NotBlank @Size(max=20) String purpose) {}
  @PostMapping
  ResponseEntity<?> request(@AuthenticationPrincipal AuthenticatedMember member, @Valid @RequestBody Input input) {
    var result=service.request(member.id(),input.applicationUrl(),input.purpose());
    return ResponseEntity.status("ready".equals(result.get("status"))?200:202).header("Cache-Control","no-store").body(result);
  }
  @GetMapping("/{id}")
  ResponseEntity<?> get(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable UUID id) {
    return ResponseEntity.ok().header("Cache-Control","no-store").body(service.get(member.id(),id.toString()));
  }
  @ExceptionHandler(FormCheckService.Failure.class)
  ResponseEntity<ApiError> failure(FormCheckService.Failure e) {
    return ResponseEntity.status(e.status).body(ApiError.of(e.code,"지원 양식 확인 상태를 확인해 주세요."));
  }
}
