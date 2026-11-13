package com.jobis.api.notice;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/**
 * 공지사항. 게시 시각이 없으면 초안, 미래면 예약, 지났으면 게시 중이다. 삭제는 삭제 시각만 기록하고 보관 기간이 지나면 정리 작업이 실제로
 * 지운다.
 */
@Entity
@Table(name = "notice")
public class Notice {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false, length = 200)
  private String title;

  @Column(nullable = false, columnDefinition = "MEDIUMTEXT")
  private String body;

  @Column(nullable = false)
  private boolean pinned;

  @Column(name = "published_at")
  private Instant publishedAt;

  @Column(name = "created_by", nullable = false)
  private Long createdBy;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  @Column(name = "deleted_at")
  private Instant deletedAt;

  protected Notice() {}

  /** 새 공지는 초안으로 만든다. 게시는 별도 행위로 감사 로그에 남긴다. */
  public Notice(String title, String body, boolean pinned, Long createdBy, Instant now) {
    this.title = title;
    this.body = body;
    this.pinned = pinned;
    this.createdBy = createdBy;
    this.createdAt = now;
    this.updatedAt = now;
  }

  public void edit(String title, String body, boolean pinned, Instant now) {
    this.title = title;
    this.body = body;
    this.pinned = pinned;
    this.updatedAt = now;
  }

  public void publish(Instant publishAt, Instant now) {
    this.publishedAt = publishAt;
    this.updatedAt = now;
  }

  public void unpublish(Instant now) {
    this.publishedAt = null;
    this.updatedAt = now;
  }

  /** 삭제 대기로 표시한다. 목록·조회에서 빠지고 보관 기간 뒤 실제로 지워진다. */
  public void markDeleted(Instant now) {
    this.deletedAt = now;
    this.updatedAt = now;
  }

  public NoticeStatus statusAt(Instant now) {
    if (publishedAt == null) return NoticeStatus.DRAFT;
    return publishedAt.isAfter(now) ? NoticeStatus.SCHEDULED : NoticeStatus.PUBLISHED;
  }

  public Long getId() {
    return id;
  }

  public String getTitle() {
    return title;
  }

  public String getBody() {
    return body;
  }

  public boolean isPinned() {
    return pinned;
  }

  public Instant getPublishedAt() {
    return publishedAt;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public Instant getUpdatedAt() {
    return updatedAt;
  }
}
