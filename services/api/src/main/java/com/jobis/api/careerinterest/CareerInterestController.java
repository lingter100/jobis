package com.jobis.api.careerinterest;

import com.jobis.api.auth.exception.AuthException;
import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 이력·관심기업 관리(/account/career)의 경력 구분·총 경력·관심 직무·관심 기업 (S15P31B103-324). */
@RestController
@RequestMapping("/api/v1/account/career-interests")
public class CareerInterestController {

  private final CareerInterestService service;

  public CareerInterestController(CareerInterestService service) {
    this.service = service;
  }

  @ModelAttribute
  void privateResponse(HttpServletResponse response) {
    response.setHeader("Cache-Control", "private, no-store");
  }

  @GetMapping
  CareerInterestView get(@AuthenticationPrincipal AuthenticatedMember member) {
    rejectAdmin(member);
    return service.get(member.id());
  }

  @PutMapping
  CareerInterestView save(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody CareerInterestInput input) {
    rejectAdmin(member);
    return service.save(member.id(), input);
  }

  /** 관리자 계정은 사용자용 계정 기능을 쓰지 않는다 (ADR-0090, AccountController와 같은 응답). */
  private static void rejectAdmin(AuthenticatedMember member) {
    if ("ADMIN".equals(member.role())) {
      throw AuthException.adminAccountFeatureNotAllowed();
    }
  }

  @ExceptionHandler(CareerInterestService.Failure.class)
  ResponseEntity<ApiError> failure(CareerInterestService.Failure failure) {
    return ResponseEntity.status(failure.status)
        .body(ApiError.of(failure.code, failure.getMessage()));
  }

  @ExceptionHandler(DataAccessException.class)
  ResponseEntity<ApiError> unavailable() {
    return ResponseEntity.status(503)
        .body(
            ApiError.of(
                "CAREER_INTEREST_UNAVAILABLE",
                "저장소에 연결할 수 없습니다. 입력 내용은 유지됩니다. 잠시 후 다시 시도해 주세요."));
  }
}
