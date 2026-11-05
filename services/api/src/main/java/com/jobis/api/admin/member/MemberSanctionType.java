package com.jobis.api.admin.member;

import java.time.Duration;

/** 회원 제재 종류 (ADR-0087). 경고는 기록만 남기고 이용을 막지 않는다. */
public enum MemberSanctionType {
  WARNING(null, "경고"),
  SUSPEND_3D(Duration.ofDays(3), "3일 정지"),
  SUSPEND_7D(Duration.ofDays(7), "7일 정지"),
  SUSPEND_30D(Duration.ofDays(30), "30일 정지"),
  PERMANENT(null, "영구 정지");

  private final Duration period;
  private final String label;

  MemberSanctionType(Duration period, String label) {
    this.period = period;
    this.label = label;
  }

  public boolean isSuspension() {
    return this != WARNING;
  }

  /** 기간 정지만 기간이 있다. 경고·영구 정지는 null. */
  public Duration period() {
    return period;
  }

  public String label() {
    return label;
  }
}
