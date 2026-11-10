package com.jobis.api.membership.admin;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** 관리자 부여 기간 회수. 사유는 필수다 (ADR-0149 결정 8). */
public record MembershipRevokeRequest(
    @NotBlank(message = "사유는 필수입니다.") @Size(max = 500, message = "사유는 500자 이하여야 합니다.")
        String reason) {}
