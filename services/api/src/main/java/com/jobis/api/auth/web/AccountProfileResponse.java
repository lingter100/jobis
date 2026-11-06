package com.jobis.api.auth.web;

import java.util.List;

/** @param realName 실명. 기존·Google 회원은 null일 수 있다 (ADR-0089) */
public record AccountProfileResponse(
    Long id,
    String email,
    String nickname,
    boolean emailVerified,
    List<String> loginMethods,
    String realName,
    String phoneNumber) {}
