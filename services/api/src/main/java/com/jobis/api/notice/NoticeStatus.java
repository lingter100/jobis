package com.jobis.api.notice;

/** 화면 표시용 공지 상태. DB에는 게시 시각만 저장하고 상태는 조회 시각 기준으로 계산한다. */
public enum NoticeStatus {
  DRAFT,
  SCHEDULED,
  PUBLISHED
}
