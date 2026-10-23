package com.jobis.api.community.domain;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.time.Instant;

/** 단방향 차단. 차단한 회원에게만 상대의 글·댓글을 숨긴다. */
@Entity
@Table(name = "community_member_block")
public class CommunityMemberBlock {

  @EmbeddedId private CommunityMemberBlockId id;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  protected CommunityMemberBlock() {}

  public CommunityMemberBlock(Long blockerId, Long blockedId, Instant now) {
    this.id = new CommunityMemberBlockId(blockerId, blockedId);
    this.createdAt = now;
  }

  public CommunityMemberBlockId getId() {
    return id;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }
}
