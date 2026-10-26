package com.jobis.api.community.web;

import jakarta.validation.constraints.NotNull;

public record BlockRequest(@NotNull(message = "차단할 사용자를 선택해 주세요.") Long memberId) {}
