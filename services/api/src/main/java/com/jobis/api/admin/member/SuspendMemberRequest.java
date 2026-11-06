package com.jobis.api.admin.member;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * 회원 제재 요청 (ADR-0087). 회원 관리와 신고 관리(사용자 신고)가 함께 쓴다.
 *
 * @param type 제재 종류. 생략하면 영구 정지(기존 호출 호환)
 */
public record SuspendMemberRequest(
    @NotBlank(message = "사유는 필수입니다.") @Size(max = 500, message = "사유는 500자 이하여야 합니다.")
        String reason,
    MemberSanctionType type) {

  public MemberSanctionType typeOrDefault() {
    return type == null ? MemberSanctionType.PERMANENT : type;
  }
}
