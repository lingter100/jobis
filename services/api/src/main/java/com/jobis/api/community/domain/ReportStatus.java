package com.jobis.api.community.domain;

/** 신고 처리 상태. 처리(RESOLVED·REJECTED)는 관리자 신고 관리(WF-ADM-13)에서 한다. */
public enum ReportStatus {
  RECEIVED,
  RESOLVED,
  REJECTED
}
