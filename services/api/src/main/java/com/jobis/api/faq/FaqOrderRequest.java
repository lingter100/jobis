package com.jobis.api.faq;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import java.util.List;

/** @param ids 분류에 속한 FAQ id 전체를 보여 줄 순서대로 */
public record FaqOrderRequest(
    @NotNull(message = "분류는 필수입니다.") FaqCategory category,
    @NotEmpty(message = "순서를 정할 FAQ가 필요합니다.") List<@NotNull Long> ids) {}
