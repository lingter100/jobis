package com.jobis.api.formobservation;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

/** 기존 기기 자격만 사용하며, 파일은 임의 ID가 아니라 승인한 필드로 요청한다. */
@RestController
@RequestMapping("/api/v1/pc-question-agent/devices/{device}/input")
public class InputAgentController {
  private final InputApprovalService service;
  public InputAgentController(InputApprovalService service) { this.service=service; }
  private String token(String value) {
    if(value==null || !value.startsWith("Bearer "))throw new FormWorkspaceService.Failure(401,"PC_DEVICE_AUTH_REQUIRED");return value.substring(7);
  }
  private ResponseEntity<?> ok(Object value) { return ResponseEntity.ok().header("Cache-Control","no-store").body(value); }
  @PostMapping("/observations") ResponseEntity<?> observe(@PathVariable UUID device,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputApprovalInput.Observation input) {
    return ok(service.observe(device.toString(),token(auth),input));
  }
  @PostMapping("/approvals/{id}/resolve") ResponseEntity<?> resolve(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputApprovalInput.Resolve input) {
    return ok(service.resolve(device.toString(),token(auth),id.toString(),input));
  }
  @PostMapping("/approvals/{id}/file") void file(@PathVariable UUID device,@PathVariable UUID id,@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody InputApprovalInput.Resolve input,HttpServletResponse response) throws IOException {
    try(var download=service.download(device.toString(),token(auth),id.toString(),input)) {
      var file=download.metadata();response.setContentType(file.mimeType());response.setContentLengthLong(file.sizeBytes());
      response.setHeader(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename(file.name(),StandardCharsets.UTF_8).build().toString());
      response.setHeader(HttpHeaders.CACHE_CONTROL,"private, no-store");response.setHeader("X-Content-Type-Options","nosniff");
      response.setHeader("Content-Security-Policy","sandbox; default-src 'none'");response.setHeader("Referrer-Policy","no-referrer");
      response.getOutputStream().write(download.content().bytes());
    }
  }
}
