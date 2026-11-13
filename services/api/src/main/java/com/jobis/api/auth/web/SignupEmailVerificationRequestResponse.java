package com.jobis.api.auth.web;

import java.time.Instant;

/**
 * @param verificationRequired false면 가입 전 이메일 인증을 요구하지 않는 설정이라 메일을 보내지 않았다. 화면은 바로 가입
 *     정보를 받는다. 이때 두 시각은 null이다
 */
public record SignupEmailVerificationRequestResponse(
    boolean verificationRequired, Instant expiresAt, Instant resendAvailableAt) {}
