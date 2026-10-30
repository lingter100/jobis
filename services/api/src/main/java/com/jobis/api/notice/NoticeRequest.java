package com.jobis.api.notice;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record NoticeRequest(
    @NotBlank(message = "제목은 필수입니다.") @Size(max = 200, message = "제목은 200자 이하여야 합니다.")
        String title,
    @NotBlank(message = "본문은 필수입니다.")
        @Size(max = 20000, message = "본문은 20,000자 이하여야 합니다.")
        String body,
    boolean pinned) {}
