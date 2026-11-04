package com.jobis.api.admin.me;

import com.jobis.api.admin.me.AdminMeViews.AdminLogin;
import com.jobis.api.admin.me.AdminMeViews.AdminMe;
import com.jobis.api.auth.web.AuthenticatedMember;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 관리자 내 계정 (SC-38). 최고 관리자·운영자 모두 쓴다. */
@RestController
@RequestMapping("/api/v1/admin/me")
public class AdminMeController {

  private final AdminMeService meService;

  public AdminMeController(AdminMeService meService) {
    this.meService = meService;
  }

  @GetMapping
  AdminMe get(@AuthenticationPrincipal AuthenticatedMember admin) {
    return meService.get(admin.id());
  }

  @PutMapping
  AdminMe update(
      @AuthenticationPrincipal AuthenticatedMember admin,
      @Valid @RequestBody UpdateMyAdminProfileRequest request) {
    return meService.update(admin.id(), request);
  }

  @GetMapping("/logins")
  List<AdminLogin> recentLogins(@AuthenticationPrincipal AuthenticatedMember admin) {
    return meService.recentLogins(admin.id());
  }
}
