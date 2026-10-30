package com.jobis.api.admin.account;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record IssueAdminAccountRequest(
    @NotBlank(message = "이메일은 필수입니다.")
        @Email(message = "올바른 이메일 형식이 아닙니다.")
        @Size(max = 255, message = "이메일은 255자 이하여야 합니다.")
        String email,
    @NotBlank(message = "이름은 필수입니다.")
        @Size(min = 2, max = 30, message = "이름은 2자 이상 30자 이하여야 합니다.")
        String name) {}
