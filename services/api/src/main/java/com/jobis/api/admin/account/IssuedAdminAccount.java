package com.jobis.api.admin.account;

/** 발급 결과. 초기 비밀번호는 이 응답에서 한 번만 보여 주고 서버에는 해시만 남긴다. */
public record IssuedAdminAccount(Long id, String email, String nickname, String initialPassword) {}
