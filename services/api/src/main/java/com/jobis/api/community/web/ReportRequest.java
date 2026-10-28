package com.jobis.api.community.web;

import com.jobis.api.community.domain.ReportTargetType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record ReportRequest(
    @NotNull(message = "신고 대상을 선택해 주세요.") ReportTargetType targetType,
    @NotNull(message = "신고 대상을 선택해 주세요.") Long targetId,
    @NotBlank(message = "신고 사유를 입력해 주세요.")
        @Size(max = 500, message = "신고 사유는 500자 이하여야 합니다.")
        String reason) {}
