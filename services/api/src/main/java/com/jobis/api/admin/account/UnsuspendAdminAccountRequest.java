package com.jobis.api.admin.account;

import jakarta.validation.constraints.Size;

/** 다시 사용 요청. 사유는 선택이다. */
public record UnsuspendAdminAccountRequest(
    @Size(max = 500, message = "사유는 500자 이하여야 합니다.") String reason) {}
