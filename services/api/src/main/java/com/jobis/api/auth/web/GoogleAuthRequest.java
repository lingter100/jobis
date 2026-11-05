package com.jobis.api.auth.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Google 로그인·가입. 가입일 때 이름·휴대폰 번호는 화면에서 필수, API는 선택이다 (ADR-0089). */
public record GoogleAuthRequest(
    @NotBlank @Size(max = 8192) String credential,
    boolean signup,
    @Size(max = 30) String nickname,
    boolean termsAgreed,
    boolean privacyAgreed,
    @Size(max = 50) String realName,
    @Size(max = 20) String phoneNumber) {}
