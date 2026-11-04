package com.jobis.api.admin.account;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * 관리자 계정 발급 요청.
 *
 * @param name 화면에 보이는 표시 이름(닉네임). 회원 닉네임과 겹치면 안 된다
 * @param realName 실명 (ADR-0086)
 * @param department 소속·직무
 * @param workPhone 업무 연락처 (선택)
 */
public record IssueAdminAccountRequest(
    @NotBlank(message = "이메일은 필수입니다.")
        @Email(message = "올바른 이메일 형식이 아닙니다.")
        @Size(max = 255, message = "이메일은 255자 이하여야 합니다.")
        String email,
    @NotBlank(message = "이름은 필수입니다.")
        @Size(min = 2, max = 30, message = "이름은 2자 이상 30자 이하여야 합니다.")
        String name,
    @NotBlank(message = "실명은 필수입니다.") @Size(max = 50, message = "실명은 50자 이하여야 합니다.")
        String realName,
    @NotBlank(message = "소속·직무는 필수입니다.")
        @Size(max = 100, message = "소속·직무는 100자 이하여야 합니다.")
        String department,
    @Size(max = 30, message = "업무 연락처는 30자 이하여야 합니다.")
        @Pattern(regexp = "^[0-9+()\\- ]*$", message = "업무 연락처는 숫자와 + ( ) - 만 입력할 수 있습니다.")
        String workPhone) {}
