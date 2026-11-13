package com.jobis.api.auth.web;

import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.service.AuthResult;
import com.jobis.api.auth.service.AuthService;
import com.jobis.api.auth.service.FindEmailService;
import com.jobis.api.auth.service.PasswordResetService;
import com.jobis.api.auth.service.SignupEmailVerificationService;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.Arrays;
import java.util.Map;
import org.springframework.http.HttpHeaders;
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
  private final PasswordResetService passwordResetService;
  private final SignupEmailVerificationService signupEmailVerificationService;
  private final AuthProperties properties;
  private final SessionCookies sessionCookies;
  private final FindEmailService findEmailService;

  public AuthController(
      AuthService authService,
      PasswordResetService passwordResetService,
      SignupEmailVerificationService signupEmailVerificationService,
      AuthProperties properties,
      SessionCookies sessionCookies,
      FindEmailService findEmailService) {
    this.authService = authService;
    this.passwordResetService = passwordResetService;
    this.signupEmailVerificationService = signupEmailVerificationService;
    this.properties = properties;
    this.sessionCookies = sessionCookies;
    this.findEmailService = findEmailService;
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

  @PostMapping("/signup/email-verification/request")
  ResponseEntity<SignupEmailVerificationRequestResponse> requestSignupEmailVerification(
      @Valid @RequestBody SignupEmailVerificationRequest request,
      HttpServletRequest servletRequest) {
    SignupEmailVerificationService.RequestResult result =
        signupEmailVerificationService.request(request.email(), servletRequest.getRemoteAddr());
    // 메일을 보냈으면 202, 인증이 필수가 아니라 보내지 않았으면 200이다.
    return (result.verificationRequired() ? ResponseEntity.accepted() : ResponseEntity.ok())
        .body(
            new SignupEmailVerificationRequestResponse(
                result.verificationRequired(), result.expiresAt(), result.resendAvailableAt()));
  }

  @PostMapping("/signup/email-verification/confirm")
  SignupEmailVerificationConfirmResponse confirmSignupEmailVerification(
      @Valid @RequestBody SignupEmailVerificationConfirmRequest request) {
    return new SignupEmailVerificationConfirmResponse(
        signupEmailVerificationService.confirm(request.token()));
  }

  @PostMapping("/login")
  ResponseEntity<MemberResponse> login(
      @Valid @RequestBody LoginRequest request, HttpServletRequest servletRequest) {
    AuthResult result =
        authService.login(
            request, servletRequest.getHeader("User-Agent"), servletRequest.getRemoteAddr());
    return authenticatedResponse(result);
  }

  @PostMapping("/password-reset/request")
  ResponseEntity<PasswordResetRequestResponse> requestPasswordReset(
      @Valid @RequestBody PasswordResetEmailRequest request,
      HttpServletRequest servletRequest) {
    passwordResetService.request(request.email(), servletRequest.getRemoteAddr());
    return ResponseEntity.accepted().body(PasswordResetRequestResponse.accepted());
  }

  /** 아이디(이메일) 찾기. 일치하는 계정이 없어도 200과 빈 목록을 준다 (ADR-0089). */
  @PostMapping("/find-email")
  FindEmailResponse findEmail(
      @Valid @RequestBody FindEmailRequest request, HttpServletRequest servletRequest) {
    return findEmailService.find(
        request.realName(), request.phoneNumber(), servletRequest.getRemoteAddr());
  }

  @PostMapping("/password-reset/confirm")
  ResponseEntity<Void> completePasswordReset(
      @Valid @RequestBody PasswordResetCompleteRequest request) {
    passwordResetService.complete(request.token(), request.newPassword());
    return ResponseEntity.noContent().build();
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
        .header(HttpHeaders.SET_COOKIE, sessionCookies.clear().toString(), sessionCookies.clearCsrf().toString())
        .build();
  }

  private ResponseEntity<MemberResponse> authenticatedResponse(AuthResult result) {
    return ResponseEntity.ok()
        .header(HttpHeaders.SET_COOKIE, sessionCookies.issue(result.sessionToken()).toString(), sessionCookies.clearCsrf().toString())
        .body(MemberResponse.from(result.member(), result.passwordChangeRequired()));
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
