package com.jobis.api.admin.account;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** 최고 관리자의 다른 관리자 프로필 수정 요청. 업무 연락처를 비우면 지운다. */
public record UpdateAdminProfileRequest(
    @NotBlank(message = "실명은 필수입니다.") @Size(max = 50, message = "실명은 50자 이하여야 합니다.")
        String realName,
    @NotBlank(message = "소속·직무는 필수입니다.")
        @Size(max = 100, message = "소속·직무는 100자 이하여야 합니다.")
        String department,
    @Size(max = 30, message = "업무 연락처는 30자 이하여야 합니다.")
        @Pattern(regexp = "^[0-9+()\\- ]*$", message = "업무 연락처는 숫자와 + ( ) - 만 입력할 수 있습니다.")
        String workPhone) {}
