package com.jobis.api.auth.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record PasswordChangeRequest(
    @NotBlank(message = "현재 비밀번호를 입력해 주세요.") @Size(max = 64) String currentPassword,
    @NotBlank(message = "새 비밀번호를 입력해 주세요.") @Size(max = 64) String newPassword) {}
