package com.jobis.api.membership.admin;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 관리자 PLUS 기간 부여. 일수는 1~365일, 사유는 필수다 (ADR-0149 결정 8). */
public record MembershipGrantRequest(
    @NotNull(message = "부여할 일수를 입력해 주세요.")
        @Min(value = 1, message = "1~365일로 입력해 주세요.")
        @Max(value = 365, message = "1~365일로 입력해 주세요.")
        Integer days,
    @NotBlank(message = "사유는 필수입니다.") @Size(max = 500, message = "사유는 500자 이하여야 합니다.")
        String reason) {}
