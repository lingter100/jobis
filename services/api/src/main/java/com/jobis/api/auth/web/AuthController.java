package com.jobis.api.auth.web;

import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.service.AuthResult;
import com.jobis.api.auth.service.AuthService;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.time.Duration;
import java.util.Arrays;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

  private final AuthService authService;
  private final AuthProperties properties;

  public AuthController(AuthService authService, AuthProperties properties) {
    this.authService = authService;
    this.properties = properties;
  }

  @GetMapping("/csrf")
  Map<String, String> csrf(CsrfToken csrfToken) {
    return Map.of("token", csrfToken.getToken(), "headerName", csrfToken.getHeaderName());
  }

  @PostMapping("/signup")
  ResponseEntity<MemberResponse> signup(
      @Valid @RequestBody SignupRequest request, HttpServletRequest servletRequest) {
    AuthResult result = authService.signup(request, servletRequest.getHeader("User-Agent"));
    return authenticatedResponse(result);
  }

  @PostMapping("/login")
  ResponseEntity<MemberResponse> login(
      @Valid @RequestBody LoginRequest request, HttpServletRequest servletRequest) {
    AuthResult result = authService.login(request, servletRequest.getHeader("User-Agent"));
    return authenticatedResponse(result);
  }

  @PostMapping("/google")
  ResponseEntity<MemberResponse> google(
      @Valid @RequestBody GoogleAuthRequest request, HttpServletRequest servletRequest) {
    AuthResult result =
        authService.googleAuthenticate(request, servletRequest.getHeader("User-Agent"));
    return authenticatedResponse(result);
  }

  @PostMapping("/google/link")
  AuthConnectionsResponse linkGoogle(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody GoogleLinkRequest request) {
    authService.linkGoogle(member.id(), request.credential(), request.password());
    return new AuthConnectionsResponse(true);
  }

  @GetMapping("/connections")
  AuthConnectionsResponse connections(@AuthenticationPrincipal AuthenticatedMember member) {
    return new AuthConnectionsResponse(authService.isGoogleConnected(member.id()));
  }

  @GetMapping("/me")
  MemberResponse me(@AuthenticationPrincipal AuthenticatedMember member) {
    return MemberResponse.from(member);
  }

  @PostMapping("/logout")
  ResponseEntity<Void> logout(HttpServletRequest request) {
    authService.logout(findSessionToken(request));
    return ResponseEntity.noContent()
        .header(HttpHeaders.SET_COOKIE, sessionCookie("", Duration.ZERO).toString())
        .build();
  }

  private ResponseEntity<MemberResponse> authenticatedResponse(AuthResult result) {
    return ResponseEntity.ok()
        .header(
            HttpHeaders.SET_COOKIE,
            sessionCookie(result.sessionToken(), properties.sessionDuration()).toString())
        .body(MemberResponse.from(result.member()));
  }

  private ResponseCookie sessionCookie(String token, Duration maxAge) {
    return ResponseCookie.from(properties.sessionCookieName(), token)
        .httpOnly(true)
        .secure(properties.cookieSecure())
        .sameSite(properties.cookieSameSite())
        .path("/")
        .maxAge(maxAge)
        .build();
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
