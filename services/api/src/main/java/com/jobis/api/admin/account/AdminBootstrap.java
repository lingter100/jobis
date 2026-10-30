package com.jobis.api.admin.account;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** API 시작 시 첫 관리자를 한 번 만든다. 관리자가 이미 있으면 아무것도 하지 않는다. */
@Component
public class AdminBootstrap implements ApplicationRunner {

  private final AdminAccountService accountService;
  private final AdminProperties properties;

  public AdminBootstrap(AdminAccountService accountService, AdminProperties properties) {
    this.accountService = accountService;
    this.properties = properties;
  }

  @Override
  public void run(ApplicationArguments args) {
    accountService.bootstrap(properties.bootstrapEmail(), properties.bootstrapInitialPassword());
  }
}
