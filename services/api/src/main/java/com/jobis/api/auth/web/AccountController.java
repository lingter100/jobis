package com.jobis.api.auth.web;

import com.jobis.api.auth.config.AuthProperties;
import com.jobis.api.auth.exception.AuthException;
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
import org.springframework.web.bind.annotation.PutMapping;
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
    rejectAdmin(member);
    return accountService.updateNickname(member.id(), request.nickname());
  }

  /** 닉네임 수정(PATCH)은 닉네임이 필수라 이름·휴대폰 번호는 따로 받는다 (ADR-0089). */
  @PutMapping("/identity")
  AccountProfileResponse updateIdentity(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody AccountIdentityRequest request) {
    rejectAdmin(member);
    return accountService.updateIdentity(member.id(), request.realName(), request.phoneNumber());
  }

  @PostMapping("/email-verification")
  ResponseEntity<EmailVerificationRequestResponse> requestEmailVerification(
      @AuthenticationPrincipal AuthenticatedMember member) {
    rejectAdmin(member);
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
    rejectAdmin(member);
    authService.changePassword(member.id(), request.currentPassword(), request.newPassword());
    return sessionExpiredResponse();
  }

  @PostMapping("/withdrawal")
  ResponseEntity<Void> withdraw(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestBody AccountWithdrawalRequest request) {
    rejectAdmin(member);
    withdrawalService.withdraw(member.id(), request);
    return sessionExpiredResponse();
  }

  /**
   * 관리자 계정은 사용자용 계정 기능(닉네임·이름·휴대폰 번호·이메일 인증·비밀번호 변경·탈퇴)을 쓰지 않는다. 비밀번호·프로필은 관리자 내 계정에서 바꾸고, 계정 정리는
   * 최고 관리자의 이용 중지·해지로 한다 (ADR-0090).
   */
  private static void rejectAdmin(AuthenticatedMember member) {
    if ("ADMIN".equals(member.role())) {
      throw AuthException.adminAccountFeatureNotAllowed();
    }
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
