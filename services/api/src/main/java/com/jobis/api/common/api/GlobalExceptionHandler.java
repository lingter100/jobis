package com.jobis.api.common.api;

import com.jobis.api.admin.AdminException;
import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.faq.FaqException;
import com.jobis.api.inquiry.InquiryException;
import com.jobis.api.notice.NoticeException;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;

@RestControllerAdvice
public class GlobalExceptionHandler {

  @ExceptionHandler(AuthException.class)
  ResponseEntity<ApiError> handleAuthException(AuthException exception) {
    return ResponseEntity.status(exception.getStatus())
        .body(
            new ApiError(
                exception.getCode(),
                exception.getMessage(),
                Instant.now(),
                exception.getDetails()));
  }

  @ExceptionHandler(AdminException.class)
  ResponseEntity<ApiError> handleAdminException(AdminException exception) {
    return ResponseEntity.status(exception.getStatus())
        .body(ApiError.of(exception.getCode(), exception.getMessage()));
  }

  @ExceptionHandler(InquiryException.class)
  ResponseEntity<ApiError> handleInquiryException(InquiryException exception) {
    return ResponseEntity.status(exception.getStatus())
        .body(ApiError.of(exception.getCode(), exception.getMessage(), exception.getDetails()));
  }

  /**
   * multipart 한도(파일 10MB·요청 11MB)를 넘으면 본문을 읽기 전에 거부된다. 한도는 서버 전체에 하나라 기능별 계약에 맞춰 오류 코드를
   * 나눈다: 문의 첨부는 ATTACHMENT_TOO_LARGE(ADR-0073), 그 밖(이력 첨부자료)은 FILE_TOO_LARGE.
   */
  @ExceptionHandler(MaxUploadSizeExceededException.class)
  ResponseEntity<ApiError> handleUploadTooLarge(HttpServletRequest request) {
    String path = request.getRequestURI();
    if (path.startsWith("/api/v1/inquiries") || path.startsWith("/api/v1/admin/inquiries")) {
      return ResponseEntity.status(HttpStatus.CONTENT_TOO_LARGE)
          .body(ApiError.of("ATTACHMENT_TOO_LARGE", "첨부 파일은 각 2MB 이하여야 합니다."));
    }
    return ResponseEntity.status(HttpStatus.CONTENT_TOO_LARGE)
        .body(ApiError.of("FILE_TOO_LARGE", "파일은 10MiB 이하로 등록해 주세요."));
  }

  @ExceptionHandler(MissingServletRequestPartException.class)
  ResponseEntity<ApiError> handleMissingPart(MissingServletRequestPartException exception) {
    return ResponseEntity.badRequest()
        .body(
            ApiError.of(
                "INVALID_REQUEST",
                "입력값을 확인해 주세요.",
                Map.of(exception.getRequestPartName(), "필수 항목입니다.")));
  }

  @ExceptionHandler(FaqException.class)
  ResponseEntity<ApiError> handleFaqException(FaqException exception) {
    return ResponseEntity.status(exception.getStatus())
        .body(ApiError.of(exception.getCode(), exception.getMessage()));
  }

  @ExceptionHandler(NoticeException.class)
  ResponseEntity<ApiError> handleNoticeException(NoticeException exception) {
    return ResponseEntity.status(exception.getStatus())
        .body(ApiError.of(exception.getCode(), exception.getMessage()));
  }

  @ExceptionHandler(CommunityException.class)
  ResponseEntity<ApiError> handleCommunityException(CommunityException exception) {
    return ResponseEntity.status(exception.getStatus())
        .body(ApiError.of(exception.getCode(), exception.getMessage(), exception.getDetails()));
  }

  /** JSON 형식 오류나 알 수 없는 enum 값(예: 글 종류)도 같은 입력값 오류로 응답한다. */
  @ExceptionHandler(HttpMessageNotReadableException.class)
  ResponseEntity<ApiError> handleUnreadable(HttpMessageNotReadableException exception) {
    return ResponseEntity.badRequest()
        .body(ApiError.of("INVALID_REQUEST", "요청 형식을 확인해 주세요."));
  }

  @ExceptionHandler(MethodArgumentNotValidException.class)
  ResponseEntity<ApiError> handleValidation(MethodArgumentNotValidException exception) {
    Map<String, String> details = new LinkedHashMap<>();
    exception
        .getBindingResult()
        .getFieldErrors()
        .forEach(error -> details.putIfAbsent(error.getField(), error.getDefaultMessage()));
    return ResponseEntity.badRequest()
        .body(ApiError.of("INVALID_REQUEST", "입력값을 확인해 주세요.", details));
  }

  @ExceptionHandler(MethodArgumentTypeMismatchException.class)
  ResponseEntity<ApiError> handleTypeMismatch(MethodArgumentTypeMismatchException exception) {
    return ResponseEntity.badRequest()
        .body(
            ApiError.of(
                "INVALID_REQUEST",
                "입력값을 확인해 주세요.",
                Map.of(exception.getName(), "허용하지 않는 값입니다.")));
  }

  /**
   * 서비스가 직접 처리하지 않은 DB 제약 위반이다. 가입·계정 변경·관리자 계정 경로에서는 사전 중복 검사를 통과한 동시 요청이 이메일·닉네임
   * 고유 제약에 걸린 경우라 계정 충돌로 응답한다. 그 밖의 경로는 계정과 무관하므로 계정 문구를 쓰지 않는다(S15P31B103-433).
   */
  @ExceptionHandler(DataIntegrityViolationException.class)
  ResponseEntity<ApiError> handleConflict(HttpServletRequest request) {
    if (isAccountPath(request.getRequestURI())) {
      return ResponseEntity.status(HttpStatus.CONFLICT)
          .body(ApiError.of("ACCOUNT_CONFLICT", "이미 사용 중인 이메일 또는 닉네임입니다."));
    }
    return ResponseEntity.status(HttpStatus.CONFLICT)
        .body(ApiError.of("DATA_CONFLICT", "다른 요청과 겹쳐 처리하지 못했습니다. 잠시 후 다시 시도해 주세요."));
  }

  private static final List<String> ACCOUNT_PATHS =
      List.of(
          "/api/v1/auth",
          "/api/v1/account",
          "/api/v1/admin/auth",
          "/api/v1/admin/accounts",
          "/api/v1/admin/me");

  private static boolean isAccountPath(String path) {
    return ACCOUNT_PATHS.stream()
        .anyMatch(prefix -> path.equals(prefix) || path.startsWith(prefix + "/"));
  }
}
