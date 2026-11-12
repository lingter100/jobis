package com.jobis.api.membership;

import com.jobis.api.common.api.ApiError;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** 멤버십·이용권 주문 오류를 공통 오류 형식으로 돌려준다 (docs/contracts/membership.md). */
@RestControllerAdvice(assignableTypes = {MembershipController.class, MembershipOrderController.class})
@Order(Ordered.HIGHEST_PRECEDENCE)
public class MembershipOrderErrors {

  @ExceptionHandler(MembershipOrderException.class)
  ResponseEntity<ApiError> order(MembershipOrderException error) {
    return ResponseEntity.status(error.status())
        .cacheControl(CacheControl.noStore())
        .body(ApiError.of(error.code(), error.getMessage(), error.details()));
  }
}
