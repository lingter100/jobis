package com.jobis.api.admin.account;

import com.jobis.api.auth.domain.Member;
import java.time.Instant;

/** 관리자 계정 목록 항목. 비밀번호·세션 정보는 담지 않는다. */
public record AdminAccountView(
    Long id, String email, String nickname, String status, Instant createdAt) {

  static AdminAccountView from(Member member) {
    return new AdminAccountView(
        member.getId(),
        member.getEmail(),
        member.getNickname(),
        member.getStatus().name(),
        member.getCreatedAt());
  }
}
