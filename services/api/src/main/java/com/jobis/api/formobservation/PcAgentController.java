package com.jobis.api.formobservation;

import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** 기기 전용 자격만 허용한다. 웹 세션 쿠키로는 이 경로를 실행할 수 없다. */
@RestController
@RequestMapping("/api/v1/pc-question-agent")
public class PcAgentController {
  private final PcQuestionService service;
  public PcAgentController(PcQuestionService service){this.service=service;}
  record Pairing(String label){}
  record Event(long generation,String leaseToken,long sequence,String state,String errorCode){}
  private String token(String value){if(value==null||!value.startsWith("Bearer "))throw new FormWorkspaceService.Failure(401,"PC_DEVICE_AUTH_REQUIRED");return value.substring(7);}
  private ResponseEntity<?> ok(Object value){return ResponseEntity.ok().header("Cache-Control","no-store").body(value);}
  @PostMapping("/pairings") ResponseEntity<?> begin(@RequestBody Pairing value,HttpServletRequest request){return ok(service.begin(value.label(),request.getRemoteAddr()));}
  @GetMapping("/devices/{device}") ResponseEntity<?> status(@PathVariable UUID device,@RequestHeader(value="Authorization",required=false) String auth,
      @RequestHeader(value="X-Jobis-Capabilities",required=false) String capabilities){return ok(service.status(device.toString(),token(auth),WebActionProgramInput.supportsGeneric(capabilities)));}
  @PostMapping("/devices/{device}/claim") ResponseEntity<?> claim(@PathVariable UUID device,@RequestHeader(value="Authorization",required=false) String auth,
      @RequestHeader(value="X-Jobis-Capabilities",required=false) String capabilities){return ok(service.claim(device.toString(),token(auth),capabilities!=null&&java.util.Arrays.stream(capabilities.split(",")).map(String::trim).anyMatch("generic-question.v1"::equals)));}
  @PostMapping("/devices/{device}/jobs/{job}/question-suggestions") ResponseEntity<?> questions(@PathVariable UUID device,@PathVariable UUID job,
      @RequestHeader(value="Authorization",required=false) String auth,@RequestBody byte[] bytes){
    return ok(service.suggestQuestions(device.toString(),token(auth),job.toString(),QuestionSuggestionInput.parse(bytes)));
  }
  @PostMapping("/devices/{device}/revoke") ResponseEntity<?> revoke(@PathVariable UUID device,@RequestHeader(value="Authorization",required=false) String auth){service.disconnect(device.toString(),token(auth));return ok(java.util.Map.of("revoked",true));}
  @PostMapping("/devices/{device}/jobs/{job}/events") ResponseEntity<?> event(@PathVariable UUID device,@PathVariable UUID job,@RequestHeader(value="Authorization",required=false) String auth,@RequestBody Event value){return ok(service.event(device.toString(),token(auth),job.toString(),value.generation(),value.leaseToken(),value.sequence(),value.state(),value.errorCode()));}
  @PostMapping("/devices/{device}/jobs/{job}/result") ResponseEntity<?> result(@PathVariable UUID device,@PathVariable UUID job,@RequestHeader(value="Authorization",required=false) String auth,@RequestHeader("X-Job-Generation") long generation,@RequestHeader("X-Job-Lease") String lease,@RequestBody byte[] value){return ok(service.complete(device.toString(),token(auth),job.toString(),generation,lease,value));}
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<ApiError> failure(FormWorkspaceService.Failure e){return ResponseEntity.status(e.status).header("Cache-Control","no-store").body(ApiError.of(e.code,"PC 연결과 문항 작업 상태를 확인해 주세요."));}
}
