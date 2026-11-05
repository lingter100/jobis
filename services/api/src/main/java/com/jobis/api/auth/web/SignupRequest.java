package com.jobis.api.auth.web;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * 이메일 회원가입. 이름·휴대폰 번호는 화면에서 필수지만 API는 생략을 허용하고, 보내면 형식을 검사한다 (ADR-0089).
 */
public record SignupRequest(
    @NotBlank(message = "이메일은 필수입니다.")
        @Email(message = "올바른 이메일 형식이 아닙니다.")
        @Size(max = 255, message = "이메일은 255자 이하여야 합니다.")
        String email,
    @NotBlank(message = "비밀번호는 필수입니다.") String password,
    @NotBlank(message = "닉네임은 필수입니다.")
        @Size(min = 2, max = 30, message = "닉네임은 2자 이상 30자 이하여야 합니다.")
        String nickname,
    @AssertTrue(message = "이용약관 동의가 필요합니다.") boolean termsAgreed,
    @AssertTrue(message = "개인정보 수집·이용 동의가 필요합니다.") boolean privacyAgreed,
    @Size(max = 512, message = "이메일 인증 토큰이 너무 깁니다.") String emailVerificationToken,
    @Size(max = 50, message = "이름은 50자 이하여야 합니다.") String realName,
    @Size(max = 20, message = "휴대폰 번호가 너무 깁니다.") String phoneNumber) {}
