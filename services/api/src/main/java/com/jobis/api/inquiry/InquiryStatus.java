package com.jobis.api.inquiry;

/** 처리 상태. 관리자 화면의 접수·처리 중·완료는 RECEIVED·IN_PROGRESS·ANSWERED이고 CLOSED는 답변 없는 종료다. */
public enum InquiryStatus {
  RECEIVED,
  IN_PROGRESS,
  ANSWERED,
  CLOSED
}
