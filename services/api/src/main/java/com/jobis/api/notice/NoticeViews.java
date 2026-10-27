package com.jobis.api.notice;

import java.time.Instant;
import java.util.List;

/** 공지 응답 형식. 사용자 응답에는 작성자·초안 정보를 넣지 않는다. */
public final class NoticeViews {

  private NoticeViews() {}

  public record NoticeSummary(Long id, String title, boolean pinned, Instant publishedAt) {
    static NoticeSummary from(Notice notice) {
      return new NoticeSummary(
          notice.getId(), notice.getTitle(), notice.isPinned(), notice.getPublishedAt());
    }
  }

  public record NoticeDetail(
      Long id, String title, String body, boolean pinned, Instant publishedAt) {
    static NoticeDetail from(Notice notice) {
      return new NoticeDetail(
          notice.getId(),
          notice.getTitle(),
          notice.getBody(),
          notice.isPinned(),
          notice.getPublishedAt());
    }
  }

  public record NoticePage(List<NoticeSummary> items, int page, int size, boolean hasNext) {}

  public record AdminNoticeSummary(
      Long id,
      String title,
      boolean pinned,
      NoticeStatus status,
      Instant publishedAt,
      Instant updatedAt) {
    static AdminNoticeSummary from(Notice notice, Instant now) {
      return new AdminNoticeSummary(
          notice.getId(),
          notice.getTitle(),
          notice.isPinned(),
          notice.statusAt(now),
          notice.getPublishedAt(),
          notice.getUpdatedAt());
    }
  }

  public record AdminNoticeDetail(
      Long id,
      String title,
      String body,
      boolean pinned,
      NoticeStatus status,
      Instant publishedAt,
      Instant createdAt,
      Instant updatedAt) {
    static AdminNoticeDetail from(Notice notice, Instant now) {
      return new AdminNoticeDetail(
          notice.getId(),
          notice.getTitle(),
          notice.getBody(),
          notice.isPinned(),
          notice.statusAt(now),
          notice.getPublishedAt(),
          notice.getCreatedAt(),
          notice.getUpdatedAt());
    }
  }

  public record AdminNoticePage(
      List<AdminNoticeSummary> items, int page, int size, boolean hasNext) {}
}
