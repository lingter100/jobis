package com.jobis.api.community.web;

import com.jobis.api.community.domain.PostType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * 글 작성 요청. 글 종류에 따라 달라지는 규칙(일반 글 본문 필수, 투표 선택지 2~5개·중복 금지)과 주제 이름 규칙(공백 정리 후 1~30자, 허용
 * 문자)은 서비스에서 검사한다. 기준은 요구사항 5.14.1절.
 */
public record CreatePostRequest(
    @NotNull(message = "글 종류를 선택해 주세요.") PostType type,
    @NotBlank(message = "제목을 입력해 주세요.")
        @Size(max = 100, message = "제목은 100자 이하여야 합니다.")
        String title,
    @Size(max = 5000, message = "본문은 5,000자 이하여야 합니다.") String body,
    @Size(max = 5, message = "선택지는 5개 이하여야 합니다.")
        List<
                @NotBlank(message = "선택지 내용을 입력해 주세요.")
                @Size(max = 100, message = "선택지는 100자 이하여야 합니다.")
                String>
            options,
    @Size(max = 100, message = "주제는 30자 이하여야 합니다.") String topicName) {}
