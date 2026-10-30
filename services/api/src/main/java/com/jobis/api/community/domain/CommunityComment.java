package com.jobis.api.community.domain;

import com.jobis.api.auth.domain.Member;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.Instant;

/** 댓글. 작성만 가능하고 수정·삭제는 없다. */
@Entity
@Table(name = "community_comment")
public class CommunityComment {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "post_id", nullable = false)
  private CommunityPost post;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "member_id", nullable = false)
  private Member author;

  @Column(nullable = false, columnDefinition = "TEXT")
  private String body;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  /** 관리자 신고 처리로 숨긴 시각 */
  @Column(name = "deleted_at")
  private Instant hiddenAt;

  protected CommunityComment() {}

  public CommunityComment(CommunityPost post, Member author, String body, Instant now) {
    this.post = post;
    this.author = author;
    this.body = body;
    this.createdAt = now;
    this.updatedAt = now;
  }

  public Long getId() {
    return id;
  }

  public CommunityPost getPost() {
    return post;
  }

  public Member getAuthor() {
    return author;
  }

  public String getBody() {
    return body;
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
