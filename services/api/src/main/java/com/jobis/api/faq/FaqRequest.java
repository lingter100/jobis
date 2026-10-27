package com.jobis.api.faq;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record FaqRequest(
    @NotNull(message = "분류는 필수입니다.") FaqCategory category,
    @NotBlank(message = "질문은 필수입니다.") @Size(max = 300, message = "질문은 300자 이하여야 합니다.")
        String question,
    @NotBlank(message = "답변은 필수입니다.")
        @Size(max = 5000, message = "답변은 5,000자 이하여야 합니다.")
        String answer,
    boolean published) {}
