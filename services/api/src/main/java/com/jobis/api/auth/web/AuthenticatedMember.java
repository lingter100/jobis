package com.jobis.api.auth.web;

public record AuthenticatedMember(Long id, String email, String nickname, String role) {}
