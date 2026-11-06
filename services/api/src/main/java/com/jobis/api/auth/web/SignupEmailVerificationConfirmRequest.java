package com.jobis.api.auth.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record SignupEmailVerificationConfirmRequest(
    @NotBlank(message = "이메일 인증 토큰은 필수입니다.")
        @Size(max = 512, message = "이메일 인증 토큰이 너무 깁니다.")
        String token) {}
