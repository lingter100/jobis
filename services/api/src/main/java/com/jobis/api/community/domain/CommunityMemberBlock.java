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

/** 단방향 차단. 차단한 회원에게만 상대의 글·댓글을 숨긴다. */
@Entity
@Table(name = "community_member_block")
public class CommunityMemberBlock implements Persistable<CommunityMemberBlockId> {

  @EmbeddedId private CommunityMemberBlockId id;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  /** 키를 직접 정하는 엔티티라 save()가 merge가 아니라 persist(INSERT)로 동작하도록 새 객체를 표시한다. */
  @Transient private boolean isNew = true;

  protected CommunityMemberBlock() {}

  public CommunityMemberBlock(Long blockerId, Long blockedId, Instant now) {
    this.id = new CommunityMemberBlockId(blockerId, blockedId);
    this.createdAt = now;
  }

  @Override
  public CommunityMemberBlockId getId() {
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

  public Instant getCreatedAt() {
    return createdAt;
  }
}
