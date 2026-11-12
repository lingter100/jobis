package com.jobis.api.community.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import java.io.Serializable;
import java.time.LocalDate;
import java.util.Objects;

/** (글, 회원, 한국 날짜) 복합 키. 같은 회원의 같은 글 조회를 하루 한 번만 세는 근거다. */
@Embeddable
public class PostViewId implements Serializable {

  @Column(name = "post_id", nullable = false)
  private Long postId;

  @Column(name = "member_id", nullable = false)
  private Long memberId;

  @Column(name = "view_date", nullable = false)
  private LocalDate viewDate;

  protected PostViewId() {}

  public PostViewId(Long postId, Long memberId, LocalDate viewDate) {
    this.postId = postId;
    this.memberId = memberId;
    this.viewDate = viewDate;
  }

  public Long getPostId() {
    return postId;
  }

  public Long getMemberId() {
    return memberId;
  }

  public LocalDate getViewDate() {
    return viewDate;
  }

  @Override
  public boolean equals(Object other) {
    if (this == other) {
      return true;
    }
    if (!(other instanceof PostViewId that)) {
      return false;
    }
    return Objects.equals(postId, that.postId)
        && Objects.equals(memberId, that.memberId)
        && Objects.equals(viewDate, that.viewDate);
  }

  @Override
  public int hashCode() {
    return Objects.hash(postId, memberId, viewDate);
  }
}
