package com.jobis.api.admin.auth;

import com.jobis.api.auth.service.AuthResult;
import com.jobis.api.auth.service.AuthService;
import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.auth.web.LoginRequest;
import com.jobis.api.auth.web.MemberResponse;
import com.jobis.api.auth.web.SessionCookies;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 관리자 전용 로그인과 비밀번호 변경. 세션 쿠키·CSRF·잠금 규칙은 일반 로그인과 같다 (ADR-0072). */
@RestController
@RequestMapping("/api/v1/admin/auth")
public class AdminAuthController {

  private final AuthService authService;
  private final SessionCookies sessionCookies;

  public AdminAuthController(AuthService authService, SessionCookies sessionCookies) {
    this.authService = authService;
    this.sessionCookies = sessionCookies;
  }

  @PostMapping("/login")
  ResponseEntity<MemberResponse> login(
      @Valid @RequestBody LoginRequest request, HttpServletRequest servletRequest) {
    AuthResult result = authService.adminLogin(request, servletRequest.getHeader("User-Agent"));
    return ResponseEntity.ok()
        .header(HttpHeaders.SET_COOKIE, sessionCookies.issue(result.sessionToken()).toString(), sessionCookies.clearCsrf().toString())
        .body(
            MemberResponse.from(
                result.member(),
                result.passwordChangeRequired(),
                authService.adminLevel(result.member())));
  }

  @PostMapping("/password")
  ResponseEntity<Void> changePassword(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @Valid @RequestBody ChangePasswordRequest request) {
    authService.changeAdminPassword(admin.id(), request.currentPassword(), request.newPassword());
    return ResponseEntity.noContent().build();
  }
}
