package com.jobis.api.admin.me;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * 본인 프로필 수정 요청.
 *
 * @param realName 실명. 비어 있는 계정만 본인이 한 번 입력할 수 있고, 입력된 실명은 최고 관리자가 고친다. 생략하면 그대로 둔다
 * @param department 소속·직무
 * @param workPhone 업무 연락처 (선택). 비우면 지운다
 */
public record UpdateMyAdminProfileRequest(
    @Size(max = 50, message = "실명은 50자 이하여야 합니다.") String realName,
    @NotBlank(message = "소속·직무는 필수입니다.")
        @Size(max = 100, message = "소속·직무는 100자 이하여야 합니다.")
        String department,
    @Size(max = 30, message = "업무 연락처는 30자 이하여야 합니다.")
        @Pattern(regexp = "^[0-9+()\\- ]*$", message = "업무 연락처는 숫자와 + ( ) - 만 입력할 수 있습니다.")
        String workPhone) {}
