package com.jobis.api.community.domain;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import java.time.Instant;
import org.springframework.data.domain.Persistable;

/** 글 좋아요. 취소하면 행을 삭제한다. */
@Entity
@Table(name = "community_post_like")
public class CommunityPostLike implements Persistable<PostMemberId> {

  @EmbeddedId private PostMemberId id;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  /**
   * 키를 직접 정하는 엔티티라 save()가 merge로 동작해 중복 행을 덮어쓰지 않도록, 새 객체는 persist(INSERT)로 저장한다.
   */
  @Transient private boolean isNew = true;

  protected CommunityPostLike() {}

  public CommunityPostLike(Long postId, Long memberId, Instant now) {
    this.id = new PostMemberId(postId, memberId);
    this.createdAt = now;
  }

  @Override
  public PostMemberId getId() {
    return id;
  }

  @Override
  public boolean isNew() {
    return isNew;
  }

  @PostLoad
  @PostPersist
  void markNotNew() {
    isNew = false;
  }
}
