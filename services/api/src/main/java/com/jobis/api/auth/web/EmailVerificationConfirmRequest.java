package com.jobis.api.auth.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record EmailVerificationConfirmRequest(
    @NotBlank(message = "인증 토큰이 필요합니다.")
        @Size(max = 200, message = "인증 토큰 형식이 올바르지 않습니다.")
        String token) {}
