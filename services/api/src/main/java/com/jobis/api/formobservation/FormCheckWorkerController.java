package com.jobis.api.formobservation;

import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** 158 전용 서버 인증 체인 안에서만 작업을 가져오고 결과를 제출한다. */
@RestController
@RequestMapping("/internal/application-form-observations/jobs")
public class FormCheckWorkerController {
  private final FormCheckService service;
  public FormCheckWorkerController(FormCheckService service) { this.service=service; }
  @PostMapping("/claim") Map<String,Object> claim() { return service.claim(); }
  @PostMapping(value="/{id}/complete",consumes="application/json")
  ResponseEntity<?> complete(@PathVariable String id, @RequestHeader("X-Form-Lease") String lease,
      @RequestHeader("Idempotency-Key") String digest, HttpServletRequest request) throws IOException {
    byte[] body=request.getInputStream().readNBytes(FormObservationValidator.MAX_BYTES+1);
    if(body.length>FormObservationValidator.MAX_BYTES) return ResponseEntity.status(413).body(ApiError.of("FORM_TOO_LARGE","양식 크기를 초과했습니다."));
    return ResponseEntity.ok(service.complete(id,lease,body,digest));
  }
  record Error(String code) {}
  @PostMapping("/{id}/fail") Map<String,Object> fail(@PathVariable String id,
      @RequestHeader("X-Form-Lease") String lease, @RequestBody Error error) { return service.fail(id,lease,error.code()); }
  @ExceptionHandler(FormCheckService.Failure.class)
  ResponseEntity<ApiError> failure(FormCheckService.Failure e) {
    return ResponseEntity.status(e.status).body(ApiError.of(e.code,"작업 임대·상태를 확인하세요."));
  }
  @ExceptionHandler({IllegalArgumentException.class,java.time.DateTimeException.class,tools.jackson.core.JacksonException.class})
  ResponseEntity<ApiError> invalid() { return ResponseEntity.badRequest().body(ApiError.of("FORM_OBSERVATION_INVALID","관찰 계약·해시·근거를 확인하세요.")); }
}
