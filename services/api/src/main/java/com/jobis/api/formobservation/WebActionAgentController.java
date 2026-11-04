package com.jobis.api.formobservation;

import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Validator;
import java.io.IOException;
import java.util.UUID;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/** 회원 웹 세션 대신 기존 연결 기기 Bearer 인증을 사용한다. 브라우저 직접 호출은 받지 않는다. */
@RestController
@RequestMapping("/api/v1/pc-question-agent/devices/{device}/input/jobs/{id}/actions")
public class WebActionAgentController {
  private final WebActionSuggestionService service;
  private final Validator validator;
  private static final JsonMapper JSON=JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
      .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
  public WebActionAgentController(WebActionSuggestionService service,Validator validator) {this.service=service;this.validator=validator;}
  @PostMapping(value="/suggest",consumes="application/json")
  ResponseEntity<?> suggest(@PathVariable UUID device,@PathVariable UUID id,HttpServletRequest request) throws IOException {
    String auth=request.getHeader("Authorization");
    if(request.getHeader("Origin")!=null||auth==null||!auth.startsWith("Bearer "))throw new FormWorkspaceService.Failure(401,"PC_DEVICE_AUTH_REQUIRED");
    byte[] raw=request.getInputStream().readNBytes(100001);
    if(raw.length>100000)throw new FormWorkspaceService.Failure(413,"WEB_ACTION_REQUEST_TOO_LARGE");
    WebActionInput.Request input;
    try {input=JSON.readValue(raw,WebActionInput.Request.class);if(input==null||!validator.validate(input).isEmpty())throw new IllegalArgumentException();}
    catch(Exception e) {throw new FormWorkspaceService.Failure(422,"WEB_ACTION_REQUEST_INVALID");}
    return ResponseEntity.ok().header("Cache-Control","private, no-store")
        .body(service.suggest(device.toString(),auth.substring(7),id.toString(),input));
  }
  @ExceptionHandler(FormWorkspaceService.Failure.class)
  ResponseEntity<?> failure(FormWorkspaceService.Failure e) {return error(e.status,e.code);}
  @ExceptionHandler(DataAccessException.class)
  ResponseEntity<?> storage() {return error(503,"WEB_ACTION_STORAGE_UNAVAILABLE");}
  private ResponseEntity<?> error(int status,String code) {
    return ResponseEntity.status(status).header("Cache-Control","private, no-store")
        .body(ApiError.of(code,"현재 양식과 PC 연결 상태를 다시 확인해 주세요."));
  }
}
