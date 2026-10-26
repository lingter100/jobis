package com.jobis.api.auth.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record GoogleAuthRequest(
    @NotBlank @Size(max = 8192) String credential,
    boolean signup,
    @Size(max = 30) String nickname,
    boolean termsAgreed,
    boolean privacyAgreed) {}
