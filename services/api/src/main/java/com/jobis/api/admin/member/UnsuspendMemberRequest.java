package com.jobis.api.admin.member;

import jakarta.validation.constraints.Size;

/** @param reason 선택. 감사 로그에 남긴다 */
public record UnsuspendMemberRequest(
    @Size(max = 500, message = "사유는 500자 이하여야 합니다.") String reason) {}
