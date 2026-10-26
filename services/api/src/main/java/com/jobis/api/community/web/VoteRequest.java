package com.jobis.api.community.web;

import jakarta.validation.constraints.NotNull;

public record VoteRequest(@NotNull(message = "선택지를 골라 주세요.") Long optionId) {}
