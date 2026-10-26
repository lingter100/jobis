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

/** 투표 기록. 1인 1표이며 변경·취소는 없다. */
@Entity
@Table(name = "community_poll_vote")
public class CommunityPollVote implements Persistable<PostMemberId> {

  @EmbeddedId private PostMemberId id;

  @Column(name = "poll_option_id", nullable = false)
  private Long pollOptionId;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  /**
   * 키를 직접 정하는 엔티티라 save()가 merge로 동작해 중복 행을 덮어쓰지 않도록, 새 객체는 persist(INSERT)로 저장한다.
   */
  @Transient private boolean isNew = true;

  protected CommunityPollVote() {}

  public CommunityPollVote(Long postId, Long memberId, Long pollOptionId, Instant now) {
    this.id = new PostMemberId(postId, memberId);
    this.pollOptionId = pollOptionId;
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

  public Long getPollOptionId() {
    return pollOptionId;
  }
}
