package com.jobis.api.formobservation;

import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Validator;
import java.io.IOException;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/api/v1/pc-question-agent/devices/{device}/input/action-rechecks")
public class WebActionRecheckAgentController {
  private final WebActionRecheckService service;private final Validator validator;
  private static final JsonMapper JSON=JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION).enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
  public WebActionRecheckAgentController(WebActionRecheckService service,Validator validator){this.service=service;this.validator=validator;}
  private String credential(HttpServletRequest request){String auth=request.getHeader("Authorization");if(request.getHeader("Origin")!=null||auth==null||!auth.startsWith("Bearer "))throw new FormWorkspaceService.Failure(401,"PC_DEVICE_AUTH_REQUIRED");return auth.substring(7);}
  private <T>T body(HttpServletRequest request,Class<T> type)throws IOException{byte[] raw=request.getInputStream().readNBytes(200001);if(raw.length>200000)throw new FormWorkspaceService.Failure(413,"WEB_ACTION_REQUEST_TOO_LARGE");try{T input=JSON.readValue(raw,type);if(input==null||!validator.validate(input).isEmpty())throw new IllegalArgumentException();return input;}catch(Exception e){throw new FormWorkspaceService.Failure(422,"WEB_ACTION_RECHECK_REQUEST_INVALID");}}
  private ResponseEntity<?> ok(Object value){return ResponseEntity.ok().header("Cache-Control","private, no-store").body(value);}
  @PostMapping("/claim") ResponseEntity<?> claim(@PathVariable UUID device,HttpServletRequest request){return ok(service.claim(device.toString(),credential(request)));}
  @PostMapping(value="/{id}/check",consumes="application/json") ResponseEntity<?> check(@PathVariable UUID device,@PathVariable UUID id,HttpServletRequest request)throws IOException{String auth=credential(request);return ok(service.check(device.toString(),auth,id.toString(),body(request,WebActionRecheckInput.Lease.class)));}
  @PostMapping(value="/{id}/result",consumes="application/json") ResponseEntity<?> result(@PathVariable UUID device,@PathVariable UUID id,HttpServletRequest request)throws IOException{String auth=credential(request);return ok(service.result(device.toString(),auth,id.toString(),body(request,WebActionRecheckInput.Result.class)));}
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<?> failure(FormWorkspaceService.Failure e){return ResponseEntity.status(e.status).header("Cache-Control","private, no-store").body(ApiError.of(e.code,"읽기 전용 재조회를 멈추고 기존 기록과 PC 연결을 확인해 주세요."));}
}
