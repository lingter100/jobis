package com.jobis.api.coverletterai;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/cover-letter-ai")
public class CoverLetterAiController {
  private static final Logger log = LoggerFactory.getLogger(CoverLetterAiController.class);
  private static final String REQUEST_ID_ATTRIBUTE = "coverLetterAiRequestId";
  private static final String REQUEST_ID_HEADER = "X-Request-ID";
  private final CoverLetterAiService service;

  public CoverLetterAiController(CoverLetterAiService service) {
    this.service = service;
  }

  @PostMapping("/suggestions")
  ResponseEntity<CoverLetterAiResult> generate(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody CoverLetterAiInput input,
      HttpServletRequest request) {
    String requestId = UUID.randomUUID().toString();
    request.setAttribute(REQUEST_ID_ATTRIBUTE, requestId);
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .header(REQUEST_ID_HEADER, requestId)
        .body(service.generate(member.id(), input, requestId));
  }

  @ExceptionHandler(CoverLetterAiException.class)
  ResponseEntity<ApiError> coverLetterAiError(
      CoverLetterAiException error, HttpServletRequest request) {
    Object attribute = request.getAttribute(REQUEST_ID_ATTRIBUTE);
    String requestId = attribute instanceof String value ? value : UUID.randomUUID().toString();
    log.warn("자소서 AI 요청 실패. requestId={} code={}", requestId, error.code());
    return ResponseEntity.status(error.status())
        .cacheControl(CacheControl.noStore())
        .header(REQUEST_ID_HEADER, requestId)
        .body(ApiError.of(error.code(), error.getMessage(), Map.of("requestId", requestId)));
  }
}
