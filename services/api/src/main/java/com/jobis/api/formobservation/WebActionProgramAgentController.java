package com.jobis.api.formobservation;

import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Validator;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/api/v1/pc-question-agent/devices/{device}/input/jobs/{job}/actions")
public class WebActionProgramAgentController {
  private final WebActionProgramService service;
  private final WebActionResumeService resumes;
  private final Validator validator;
  private static final JsonMapper JSON=JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
      .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
  public WebActionProgramAgentController(WebActionProgramService service,WebActionResumeService resumes,Validator validator){this.service=service;this.resumes=resumes;this.validator=validator;}
  private String credential(HttpServletRequest request) {
    String auth=request.getHeader("Authorization");
    if(request.getHeader("Origin")!=null||auth==null||!auth.startsWith("Bearer "))throw new FormWorkspaceService.Failure(401,"PC_DEVICE_AUTH_REQUIRED");return auth.substring(7);
  }
  private <T> T body(HttpServletRequest request,Class<T> type) throws IOException {
    // 누적 결과는 제한된 256개 상세와 기존 누락·재조회 목록을 함께 보존한다.
    int limit=type==WebActionProgramInput.Result.class?2*1024*1024:type==WebActionResumeInput.class?1024*1024:200000;
    byte[] raw=request.getInputStream().readNBytes(limit+1);if(raw.length>limit)throw new FormWorkspaceService.Failure(413,"WEB_ACTION_REQUEST_TOO_LARGE");
    try {T input=JSON.readValue(raw,type);if(input==null||!validator.validate(input).isEmpty())throw new IllegalArgumentException();return input;}
    catch(Exception e){throw new FormWorkspaceService.Failure(422,"WEB_ACTION_REQUEST_INVALID");}
  }
  private ResponseEntity<?> ok(Object result){return ResponseEntity.ok().header("Cache-Control","private, no-store").body(result);}
  @PostMapping(value="/program",consumes="application/json") ResponseEntity<?> program(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);var result=service.get(device.toString(),credential,job.toString(),body(request,WebActionProgramInput.Device.class));
    String capabilities=request.getHeader("X-Jobis-Capabilities");
    if(result.containsKey("protocolRecoverySourceJobId")&&(capabilities==null||capabilities.length()>200||java.util.Arrays.stream(capabilities.split(",")).noneMatch(value->value.strip().equals("generic-protocol-recovery.v1"))))
      throw new FormWorkspaceService.Failure(409,"WEB_ACTION_RECOVERY_DEVICE_UPGRADE_REQUIRED");
    return ok(result);
  }
  @PostMapping(value="/recovery-evidence",consumes="application/json") ResponseEntity<?> recoveryEvidence(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);return ok(service.recoveryEvidence(device.toString(),credential,job.toString(),body(request,WebActionProgramInput.RecoveryEvidence.class)));
  }
  @PostMapping(value="/resume",consumes="application/json") ResponseEntity<?> resume(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);return ok(resumes.resume(device.toString(),credential,job.toString(),body(request,WebActionResumeInput.class)));
  }
  @PostMapping(value="/resolve",consumes="application/json") ResponseEntity<?> resolve(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);return ok(service.resolve(device.toString(),credential,job.toString(),body(request,WebActionProgramInput.Bound.class)));
  }
  @PostMapping(value="/allocate-source",consumes="application/json") ResponseEntity<?> allocateSource(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);return ok(service.allocateSource(device.toString(),credential,job.toString(),body(request,WebActionSourceInput.Allocate.class)));
  }
  @PostMapping(value="/authorize",consumes="application/json") ResponseEntity<?> authorize(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);return ok(service.authorize(device.toString(),credential,job.toString(),body(request,WebActionProgramInput.Authorize.class)));
  }
  @PostMapping(value="/receipt",consumes="application/json") ResponseEntity<?> receipt(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);return ok(service.receipt(device.toString(),credential,job.toString(),body(request,WebActionProgramInput.Receipt.class)));
  }
  @PostMapping(value="/protocol-response",consumes="application/json") ResponseEntity<?> protocolResponse(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);return ok(service.protocolResponse(device.toString(),credential,job.toString(),body(request,WebActionProgramInput.ProtocolResponse.class)));
  }
  @PostMapping(value="/request-authorize",consumes="application/json") ResponseEntity<?> requestAuthorize(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);return ok(service.authorizeRequest(device.toString(),credential,job.toString(),body(request,WebActionProgramInput.RequestAuthorize.class)));
  }
  @PostMapping(value="/result",consumes="application/json") ResponseEntity<?> result(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request) throws IOException {
    String credential=credential(request);return ok(service.record(device.toString(),credential,job.toString(),body(request,WebActionProgramInput.Result.class)));
  }
  @PostMapping(value="/file",consumes="application/json") void file(@PathVariable UUID device,@PathVariable UUID job,HttpServletRequest request,HttpServletResponse response) throws IOException {
    String credential=credential(request);
    try(var download=service.download(device.toString(),credential,job.toString(),body(request,WebActionProgramInput.Bound.class))) {
      var file=download.metadata();response.setContentType(file.mimeType());response.setContentLengthLong(file.sizeBytes());
      response.setHeader(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename(file.name(),StandardCharsets.UTF_8).build().toString());
      response.setHeader(HttpHeaders.CACHE_CONTROL,"private, no-store");response.setHeader("X-Content-Type-Options","nosniff");response.setHeader("Content-Security-Policy","sandbox; default-src 'none'");
      response.getOutputStream().write(download.content().bytes());
    }
  }
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<?> failure(FormWorkspaceService.Failure e) {
    return ResponseEntity.status(e.status).header("Cache-Control","private, no-store").body(ApiError.of(e.code,"작업을 멈추고 원본 자료와 현재 PC 상태를 확인해 주세요."));
  }
}
