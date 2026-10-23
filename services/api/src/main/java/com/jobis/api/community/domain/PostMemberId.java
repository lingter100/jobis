package com.jobis.api.community.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import java.io.Serializable;
import java.util.Objects;

/** (글, 회원) 복합 키. 좋아요·투표가 1인 1회임을 PK로 보장한다. */
@Embeddable
public class PostMemberId implements Serializable {

  @Column(name = "post_id", nullable = false)
  private Long postId;

  @Column(name = "member_id", nullable = false)
  private Long memberId;

  protected PostMemberId() {}

  public PostMemberId(Long postId, Long memberId) {
    this.postId = postId;
    this.memberId = memberId;
  }

  public Long getPostId() {
    return postId;
  }

  public Long getMemberId() {
    return memberId;
  }

  @Override
  public boolean equals(Object other) {
    if (this == other) {
      return true;
    }
    if (!(other instanceof PostMemberId that)) {
      return false;
    }
    return Objects.equals(postId, that.postId) && Objects.equals(memberId, that.memberId);
  }

  @Override
  public int hashCode() {
    return Objects.hash(postId, memberId);
  }
}
