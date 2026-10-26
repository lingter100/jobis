package com.jobis.api.auth.web;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record GoogleLinkRequest(
    @NotBlank @Size(max = 8192) String credential,
    @NotBlank @Size(max = 64) String password) {}
