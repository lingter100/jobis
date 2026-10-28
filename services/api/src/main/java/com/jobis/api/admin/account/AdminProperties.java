package com.jobis.api.admin.account;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 첫 관리자 생성 값. 비밀 값이라 환경변수로만 받고 저장소에 커밋하지 않는다 (ADR-0071).
 *
 * @param bootstrapEmail 첫 관리자 로그인 이메일
 * @param bootstrapInitialPassword 첫 관리자 초기 비밀번호. 첫 로그인 때 변경해야 한다
 */
@ConfigurationProperties("jobis.admin")
public record AdminProperties(String bootstrapEmail, String bootstrapInitialPassword) {}
