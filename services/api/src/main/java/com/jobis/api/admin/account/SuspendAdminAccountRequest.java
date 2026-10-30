package com.jobis.api.admin.account;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record SuspendAdminAccountRequest(
    @NotBlank(message = "사유는 필수입니다.")
        @Size(max = 500, message = "사유는 500자 이하여야 합니다.")
        String reason) {}
