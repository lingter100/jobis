package com.jobis.api.auth.web;

import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.service.AccountService;
import com.jobis.api.auth.service.AccountWithdrawalService;
import com.jobis.api.auth.service.AuthService;
import com.jobis.api.auth.service.EmailVerificationService;
import jakarta.validation.Valid;
import java.time.Duration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/account")
public class AccountController {

  private final AccountService accountService;
  private final AuthService authService;
  private final EmailVerificationService emailVerificationService;
  private final AccountWithdrawalService withdrawalService;
  private final AuthProperties authProperties;

  public AccountController(
      AccountService accountService,
      AuthService authService,
      EmailVerificationService emailVerificationService,
      AccountWithdrawalService withdrawalService,
      AuthProperties authProperties) {
    this.accountService = accountService;
    this.authService = authService;
    this.emailVerificationService = emailVerificationService;
    this.withdrawalService = withdrawalService;
    this.authProperties = authProperties;
  }

  @GetMapping
  AccountProfileResponse profile(@AuthenticationPrincipal AuthenticatedMember member) {
    return accountService.getProfile(member.id());
  }

  @PatchMapping
  AccountProfileResponse update(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody AccountUpdateRequest request) {
    return accountService.updateNickname(member.id(), request.nickname());
  }

  @PostMapping("/email-verification")
  ResponseEntity<EmailVerificationRequestResponse> requestEmailVerification(
      @AuthenticationPrincipal AuthenticatedMember member) {
    EmailVerificationService.RequestResult result = emailVerificationService.request(member.id());
    return ResponseEntity.accepted()
        .body(
            new EmailVerificationRequestResponse(
                result.expiresAt(), result.resendAvailableAt()));
  }

  @PostMapping("/email-verification/confirm")
  ResponseEntity<Void> confirmEmailVerification(
      @Valid @RequestBody EmailVerificationConfirmRequest request) {
    emailVerificationService.confirm(request.token());
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/password")
  ResponseEntity<Void> changePassword(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody PasswordChangeRequest request) {
    authService.changePassword(member.id(), request.currentPassword(), request.newPassword());
    return sessionExpiredResponse();
  }

  @PostMapping("/withdrawal")
  ResponseEntity<Void> withdraw(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody AccountWithdrawalRequest request) {
    withdrawalService.withdraw(member.id(), request);
    return sessionExpiredResponse();
  }

  private ResponseEntity<Void> sessionExpiredResponse() {
    ResponseCookie cookie =
        ResponseCookie.from(authProperties.sessionCookieName(), "")
            .httpOnly(true)
            .secure(authProperties.cookieSecure())
            .sameSite(authProperties.cookieSameSite())
            .path("/")
            .maxAge(Duration.ZERO)
            .build();
    return ResponseEntity.noContent()
        .header(HttpHeaders.SET_COOKIE, cookie.toString())
        .build();
  }
}
