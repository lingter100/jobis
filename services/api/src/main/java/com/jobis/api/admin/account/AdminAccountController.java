package com.jobis.api.admin.account;

import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 관리자 계정 목록·발급·이용 중지·다시 사용·해지·권한 변경. 최고 관리자 검사는 보안 설정의 /api/v1/admin/accounts/** 규칙이 한다. */
@RestController
@RequestMapping("/api/v1/admin/accounts")
public class AdminAccountController {

  private final AdminAccountService accountService;

  public AdminAccountController(AdminAccountService accountService) {
    this.accountService = accountService;
  }

  @GetMapping
  List<AdminAccountView> list() {
    return accountService.list();
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  IssuedAdminAccount issue(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @Valid @RequestBody IssueAdminAccountRequest request) {
    return accountService.issue(admin.id(), request);
  }

  @PostMapping("/{memberId}/suspend")
  AdminAccountView suspend(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @Valid @RequestBody SuspendAdminAccountRequest request) {
    return accountService.suspend(admin.id(), memberId, request.reason());
  }

  @PostMapping("/{memberId}/unsuspend")
  AdminAccountView unsuspend(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @Valid @RequestBody(required = false) UnsuspendAdminAccountRequest request) {
    return accountService.unsuspend(
        admin.id(), memberId, request == null ? null : request.reason());
  }

  @PutMapping("/{memberId}/level")
  AdminAccountView changeLevel(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @Valid @RequestBody ChangeAdminLevelRequest request) {
    return accountService.changeLevel(admin.id(), memberId, request.level());
  }

  @PutMapping("/{memberId}/profile")
  AdminAccountView updateProfile(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @Valid @RequestBody UpdateAdminProfileRequest request) {
    return accountService.updateProfile(admin.id(), memberId, request);
  }

  @PostMapping("/{memberId}/revoke")
  AdminAccountView revoke(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @PathVariable Long memberId,
      @Valid @RequestBody RevokeAdminAccountRequest request) {
    return accountService.revoke(admin.id(), memberId, request.reason());
  }
}
