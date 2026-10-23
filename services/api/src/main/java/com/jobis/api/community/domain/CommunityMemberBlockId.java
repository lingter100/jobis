package com.jobis.api.community.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import java.io.Serializable;
import java.util.Objects;

@Embeddable
public class CommunityMemberBlockId implements Serializable {

  @Column(name = "blocker_id", nullable = false)
  private Long blockerId;

  @Column(name = "blocked_id", nullable = false)
  private Long blockedId;

  protected CommunityMemberBlockId() {}

  public CommunityMemberBlockId(Long blockerId, Long blockedId) {
    this.blockerId = blockerId;
    this.blockedId = blockedId;
  }

  public Long getBlockerId() {
    return blockerId;
  }

  public Long getBlockedId() {
    return blockedId;
  }

  @Override
  public boolean equals(Object other) {
    if (this == other) {
      return true;
    }
    if (!(other instanceof CommunityMemberBlockId that)) {
      return false;
    }
    return Objects.equals(blockerId, that.blockerId) && Objects.equals(blockedId, that.blockedId);
  }

  @Override
  public int hashCode() {
    return Objects.hash(blockerId, blockedId);
  }
}
