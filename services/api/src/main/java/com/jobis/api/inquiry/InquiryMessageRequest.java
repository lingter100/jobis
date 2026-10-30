package com.jobis.api.inquiry;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * 대화 글 요청 (multipart의 message 부분). 사용자 추가 질문과 관리자 답변이 같은 형식을 쓴다.
 *
 * @param clientRequestId 글 입력란을 열 때 만든 UUID. 다시 보내도 한 번만 저장된다
 */
public record InquiryMessageRequest(
    @NotBlank(message = "요청 ID는 필수입니다.")
        @Pattern(
            regexp = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$",
            message = "요청 ID 형식이 올바르지 않습니다.")
        String clientRequestId,
    @NotBlank(message = "내용을 입력해 주세요.") @Size(max = 5000, message = "내용은 5,000자 이하여야 합니다.")
        String body) {}
