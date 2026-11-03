package com.jobis.api.auth.web;

import java.time.Instant;

public record SignupEmailVerificationRequestResponse(
    Instant expiresAt, Instant resendAvailableAt) {}
