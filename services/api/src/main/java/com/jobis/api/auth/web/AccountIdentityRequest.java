package com.jobis.api.auth.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** 내 계정의 이름·휴대폰 번호 등록·수정. 둘 다 필수다 (ADR-0089). */
public record AccountIdentityRequest(
    @NotBlank(message = "이름을 입력해 주세요.") @Size(max = 50, message = "이름은 50자 이하여야 합니다.")
        String realName,
    @NotBlank(message = "휴대폰 번호를 입력해 주세요.") @Size(max = 20, message = "휴대폰 번호가 너무 깁니다.")
        String phoneNumber) {}
