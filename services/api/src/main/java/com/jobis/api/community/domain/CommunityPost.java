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

  /** 관리자 신고 처리로 숨긴 시각. 사용자 삭제 기능은 없다. */
  @Column(name = "deleted_at")
  private Instant hiddenAt;

  protected CommunityPost() {}

  public CommunityPost(Member author, PostType type, String title, String body, Instant now) {
    this.author = author;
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
