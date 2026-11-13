package com.jobis.api.admin.auth;

import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.service.AuthResult;
import com.jobis.api.auth.service.AuthService;
import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.auth.web.LoginRequest;
import com.jobis.api.auth.web.MemberResponse;
import com.jobis.api.auth.web.SessionCookies;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.Arrays;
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
  private final AuthProperties properties;

  public AdminAuthController(
      AuthService authService, SessionCookies sessionCookies, AuthProperties properties) {
    this.authService = authService;
    this.sessionCookies = sessionCookies;
    this.properties = properties;
  }

  @PostMapping("/login")
  ResponseEntity<MemberResponse> login(
      @Valid @RequestBody LoginRequest request, HttpServletRequest servletRequest) {
    AuthResult result =
        authService.adminLogin(
            request, servletRequest.getHeader("User-Agent"), servletRequest.getRemoteAddr());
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
      @Valid @RequestBody ChangePasswordRequest request,
      HttpServletRequest servletRequest) {
    // 지금 쓰는 세션은 유지하고 다른 기기의 로그인만 끝낸다.
    authService.changeAdminPassword(
        admin.id(),
        request.currentPassword(),
        request.newPassword(),
        findSessionToken(servletRequest));
    return ResponseEntity.noContent().build();
  }

  private String findSessionToken(HttpServletRequest request) {
    if (request.getCookies() == null) {
      return null;
    }
    return Arrays.stream(request.getCookies())
        .filter(cookie -> properties.sessionCookieName().equals(cookie.getName()))
        .map(Cookie::getValue)
        .findFirst()
        .orElse(null);
  }
}
