package com.jobis.api.auth.web;

import java.time.Instant;

public record EmailVerificationRequestResponse(
    Instant expiresAt, Instant resendAvailableAt) {}
