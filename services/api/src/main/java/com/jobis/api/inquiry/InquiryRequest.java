package com.jobis.api.inquiry;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * 문의 접수 요청 (multipart의 inquiry 부분).
 *
 * @param clientRequestId 웹이 문의 창을 열 때 만든 UUID. 다시 보내도 한 건만 접수된다
 * @param postingId 공고 오류 신고일 때만. 공개 공고 API의 문자열 ID
 * @param postingUrl 공고 오류 신고일 때만. 신고한 공고 상세 주소
 */
public record InquiryRequest(
    @NotBlank(message = "요청 ID는 필수입니다.")
        @Pattern(
            regexp = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$",
            message = "요청 ID 형식이 올바르지 않습니다.")
        String clientRequestId,
    @NotNull(message = "문의 유형을 선택해 주세요.") InquiryType type,
    @NotBlank(message = "문의 내용을 입력해 주세요.")
        @Size(max = 5000, message = "문의 내용은 5,000자 이하여야 합니다.")
        String content,
    @NotBlank(message = "답변 받을 이메일을 입력해 주세요.")
        @Email(message = "올바른 이메일 형식이 아닙니다.")
        @Size(max = 255, message = "이메일은 255자 이하여야 합니다.")
        String replyEmail,
    @AssertTrue(message = "개인정보 수집·이용에 동의해 주세요.") boolean privacyAgreed,
    @Size(max = 191, message = "공고 ID가 너무 깁니다.") String postingId,
    @Size(max = 2048, message = "공고 주소가 너무 깁니다.") String postingUrl) {}
