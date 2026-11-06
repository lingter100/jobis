package com.jobis.api.community.domain;

import com.jobis.api.auth.domain.Member;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "community_post")
public class CommunityPost {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "member_id", nullable = false)
  private Member author;

  /** 주제. 글당 0~1개이며 없으면 null이다 (WF-CMT-07). */
  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "topic_id")
  private CommunityTopic topic;

  @Enumerated(EnumType.STRING)
  @Column(name = "post_type", nullable = false, length = 20)
  private PostType type;

  @Column(nullable = false, length = 100)
  private String title;

  @Column(nullable = false, columnDefinition = "TEXT")
  private String body;

  @Column(name = "view_count", nullable = false)
  private int viewCount;

  @Column(name = "like_count", nullable = false)
  private int likeCount;

  @Column(name = "comment_count", nullable = false)
  private int commentCount;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  /** 관리자 신고 처리로 숨긴 시각. 관리자가 복구하면 null로 돌아간다. */
  @Column(name = "deleted_at")
  private Instant hiddenAt;

  /** 작성자가 삭제(숨김)한 시각. 관리자 숨김과 따로 기록하며 되돌리지 않는다. */
  @Column(name = "author_deleted_at")
  private Instant authorDeletedAt;

  protected CommunityPost() {}

  public CommunityPost(Member author, PostType type, String title, String body, Instant now) {
    this(author, null, type, title, body, now);
  }

  public CommunityPost(
      Member author, CommunityTopic topic, PostType type, String title, String body, Instant now) {
    this.author = author;
    this.topic = topic;
    this.type = type;
    this.title = title;
    this.body = body;
    this.createdAt = now;
    this.updatedAt = now;
  }

  public Long getId() {
    return id;
  }

  public Member getAuthor() {
    return author;
  }

  public CommunityTopic getTopic() {
    return topic;
  }

  public PostType getType() {
    return type;
  }

  public String getTitle() {
    return title;
  }

  public String getBody() {
    return body;
  }

  public int getViewCount() {
    return viewCount;
  }

  public int getLikeCount() {
    return likeCount;
  }

  public int getCommentCount() {
    return commentCount;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public Instant getHiddenAt() {
    return hiddenAt;
  }

  public Instant getAuthorDeletedAt() {
    return authorDeletedAt;
  }

  /** 작성자가 삭제(숨김)한다. 이미 삭제한 글이면 처음 시각을 유지한다. */
  public void deleteByAuthor(Instant now) {
    if (authorDeletedAt == null) {
      authorDeletedAt = now;
      updatedAt = now;
    }
  }

  /** 관리자 신고 처리로 숨긴다 (WF-ADM-13). */
  public void hide(Instant now) {
    hiddenAt = now;
    updatedAt = now;
  }

  /** 숨김을 해제한다 (WF-ADM-13). */
  public void restore(Instant now) {
    hiddenAt = null;
    updatedAt = now;
  }
}
