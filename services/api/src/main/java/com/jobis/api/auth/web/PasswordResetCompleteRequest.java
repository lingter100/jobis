package com.jobis.api.auth.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record PasswordResetCompleteRequest(
    @NotBlank(message = "재설정 토큰은 필수입니다.")
        @Size(max = 256, message = "재설정 토큰이 너무 깁니다.")
        String token,
    @NotBlank(message = "새 비밀번호는 필수입니다.")
        @Size(max = 64, message = "비밀번호는 64자 이하여야 합니다.")
        String newPassword) {}
