package com.jobis.api.admin.audit;

/** 감사 로그 행위. 새 관리 기능을 만들 때 여기에 추가한다. */
public enum AdminAuditAction {
  ADMIN_BOOTSTRAP,
  ADMIN_ACCOUNT_CREATE,
  ROLE_REVOKE,
  NOTICE_PUBLISH,
  NOTICE_UNPUBLISH,
  FAQ_EDIT,
  INQUIRY_ANSWER,
  INQUIRY_STATUS,
  MEMBER_SUSPEND,
  MEMBER_UNSUSPEND,
  REPORT_HIDE,
  REPORT_RESTORE,
  REPORT_REJECT
}
