package com.jobis.api.auth.web;

import java.util.List;

public record AccountProfileResponse(
    Long id,
    String email,
    String nickname,
    boolean emailVerified,
    List<String> loginMethods) {}
