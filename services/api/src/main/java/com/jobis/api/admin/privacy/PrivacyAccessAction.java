package com.jobis.api.admin.privacy;

/** 개인정보 조회 기록의 수행 업무 (ADR-0088). */
public enum PrivacyAccessAction {
  /** 회원 목록·검색. 결과 회원 ID와 조회 조건을 남긴다 */
  MEMBER_LIST,
  /** 회원 단건·상세 */
  MEMBER_DETAIL,
  /** 전체 이메일 보기 */
  MEMBER_EMAIL_VIEW,
  /** 문의 상세 열람 */
  INQUIRY_DETAIL
}
