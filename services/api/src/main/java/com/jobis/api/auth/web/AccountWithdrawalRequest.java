package com.jobis.api.auth.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AccountWithdrawalRequest(
    @Size(max = 64) String password,
    @Size(max = 8192) String googleCredential,
    @NotBlank(message = "탈퇴 확인 문구를 입력해 주세요.") @Size(max = 20) String confirmation) {}
