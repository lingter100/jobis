package com.jobis.api.formobservation;

import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(FormObservationSecurity.PATH)
public class FormObservationController {
  private final FormObservationStore store;
  public FormObservationController(FormObservationStore store) { this.store = store; }

  @PostMapping(consumes = "application/json", produces = "application/json")
  public ResponseEntity<?> save(HttpServletRequest request,
      @RequestHeader(value = "Idempotency-Key", required = false) String key) throws IOException {
    byte[] body = request.getInputStream().readNBytes(FormObservationValidator.MAX_BYTES + 1);
    if (body.length > FormObservationValidator.MAX_BYTES)
      return ResponseEntity.status(413).body(ApiError.of("FORM_TOO_LARGE", "관찰 크기 제한을 초과했습니다."));
    try { return ResponseEntity.status(201).body(store.save(body, key)); }
    catch (FormObservationStore.Conflict conflict) { throw conflict; }
    catch (IllegalArgumentException | java.time.DateTimeException | tools.jackson.core.JacksonException invalid) {
      return ResponseEntity.badRequest().body(ApiError.of("FORM_OBSERVATION_INVALID", "관찰 계약·해시·근거를 확인하세요."));
    }
  }

  @GetMapping(value = "/{id}", produces = "application/json")
  public Map<String, Object> get(@PathVariable String id) { return store.get(id); }

  @ExceptionHandler(FormObservationStore.Missing.class)
  ResponseEntity<ApiError> missing() {
    return ResponseEntity.status(404).body(ApiError.of("FORM_OBSERVATION_NOT_FOUND", "저장된 관찰이 없습니다."));
  }
  @ExceptionHandler(FormObservationStore.Conflict.class)
  ResponseEntity<ApiError> conflict() {
    return ResponseEntity.status(409).body(ApiError.of("FORM_OBSERVATION_CONFLICT", "같은 전송 키에 다른 관찰이 있습니다."));
  }
}
