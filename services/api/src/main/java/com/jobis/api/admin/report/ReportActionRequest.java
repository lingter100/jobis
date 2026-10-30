package com.jobis.api.admin.report;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** 신고 처리 사유. 신고 테이블에는 칸이 없어 감사 로그에 남긴다. */
public record ReportActionRequest(
    @NotBlank(message = "처리 사유는 필수입니다.")
        @Size(max = 500, message = "사유는 500자 이하여야 합니다.")
        String reason) {}
