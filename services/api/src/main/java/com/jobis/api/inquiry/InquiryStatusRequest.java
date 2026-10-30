package com.jobis.api.inquiry;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** @param reason 종료(CLOSED)할 때 필수. 감사 로그와 문의 종료 사유에 남긴다 */
public record InquiryStatusRequest(
    @NotNull(message = "바꿀 상태를 선택해 주세요.") InquiryStatus status,
    @Size(max = 500, message = "사유는 500자 이하여야 합니다.") String reason) {}
