package com.jobis.api.admin.me;

import java.time.Instant;

/** 세션 한 행에서 로그인 기록에 필요한 값만 읽는다. 세션 토큰 해시는 읽지 않는다. */
public record AdminLoginRecord(
    Instant loggedInAt, String browserLabel, Instant expiresAt, Instant revokedAt) {}
