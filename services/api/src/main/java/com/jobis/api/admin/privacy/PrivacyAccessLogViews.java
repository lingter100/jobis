package com.jobis.api.admin.privacy;

import java.time.Instant;
import java.util.List;

/** 개인정보 조회 기록 점검 응답 (ADR-0088). */
public final class PrivacyAccessLogViews {

  private PrivacyAccessLogViews() {}

  /**
   * 기록 한 건.
   *
   * @param detail 조회 조건·결과 회원 ID 등 JSON 문자열. 없으면 null
   */
  public record LogItem(
      Long id,
      Instant createdAt,
      Long adminId,
      String adminNickname,
      PrivacyAccessAction action,
      String targetType,
      Long targetId,
      String detail,
      String clientIp) {}

  public record LogPage(List<LogItem> items, int page, int size, boolean hasNext) {}
}
