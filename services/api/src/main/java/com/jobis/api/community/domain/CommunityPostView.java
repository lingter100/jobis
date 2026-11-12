package com.jobis.api.community.domain;

import com.jobis.api.auth.domain.Member;
import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.Instant;

/**
 * 글 조회 기록. 회원·글·한국 날짜마다 한 행이며 그날 첫 조회에만 조회 수를 올린다(요구사항 5.14.1절). 보관 기간이 지나면 정리 작업이 지우고,
 * 탈퇴하면 함께 지운다. 저장은 {@code CommunityPostViewRepository#insertIfAbsent}로 한다.
 */
@Entity
@Table(name = "community_post_view")
public class CommunityPostView {

  @EmbeddedId private PostViewId id;

  /** 키 컬럼을 읽기 전용으로 다시 연결해 외래 키를 만든다. 값은 {@link #id}로만 쓴다. */
  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "post_id", nullable = false, insertable = false, updatable = false)
  private CommunityPost post;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "member_id", nullable = false, insertable = false, updatable = false)
  private Member member;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  protected CommunityPostView() {}

  public PostViewId getId() {
    return id;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }
}
