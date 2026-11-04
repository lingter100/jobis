package com.jobis.api.admin.account;

/** 관리자 권한 단계 (ADR-0086). */
public enum AdminLevel {
  /** 최고 관리자. 운영자 업무에 더해 관리자 계정 발급·이용 중지·다시 사용·해지와 권한 변경을 한다. */
  SUPER,
  /** 운영자. 공지·FAQ·문의·회원·신고 업무만 한다. */
  OPERATOR
}
