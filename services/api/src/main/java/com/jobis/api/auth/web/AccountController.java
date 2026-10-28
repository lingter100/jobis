package com.jobis.api.auth.web;

import com.jobis.api.auth.service.AccountService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/account")
public class AccountController {

  private final AccountService accountService;

  public AccountController(AccountService accountService) {
    this.accountService = accountService;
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
}
