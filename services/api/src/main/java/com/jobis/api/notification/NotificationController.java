package com.jobis.api.notification;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import java.util.UUID;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/notifications")
public class NotificationController {
  private final NotificationService service;

  public NotificationController(NotificationService service) {
    this.service = service;
  }

  @GetMapping
  NotificationPage list(
      @AuthenticationPrincipal AuthenticatedMember member,
      @RequestParam(defaultValue = "50") int limit,
      @RequestParam(defaultValue = "0") int offset) {
    return service.list(member.id(), limit, offset);
  }

  @PatchMapping("/{id}/read")
  NotificationView read(
      @AuthenticationPrincipal AuthenticatedMember member, @PathVariable UUID id) {
    return service.markRead(member.id(), id.toString());
  }

  @ExceptionHandler(NotificationException.class)
  ResponseEntity<ApiError> notificationError(NotificationException error) {
    return ResponseEntity.status(error.getStatus())
        .body(ApiError.of(error.getCode(), error.getMessage()));
  }

  @ExceptionHandler(DataAccessException.class)
  ResponseEntity<ApiError> storageUnavailable(DataAccessException error) {
    return ResponseEntity.status(503)
        .body(ApiError.of("NOTIFICATION_STORE_UNAVAILABLE", "알림을 저장하거나 조회하지 못했습니다. 다시 시도해 주세요."));
  }
}
