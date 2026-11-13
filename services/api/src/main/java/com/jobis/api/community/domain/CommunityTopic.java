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
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

/** 커뮤니티 주제 (WF-CMT-07). 같은 주제 판단은 normalizedName으로 하고 표시는 처음 만든 이름을 쓴다. */
@Entity
@Table(
    name = "community_topic",
    uniqueConstraints =
        @UniqueConstraint(name = "uk_topic_normalized", columnNames = "normalized_name"))
public class CommunityTopic {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false, length = 30)
  private String name;

  @Column(name = "normalized_name", nullable = false, length = 30)
  private String normalizedName;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "created_by", nullable = false)
  private Member createdBy;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  protected CommunityTopic() {}

  public Long getId() {
    return id;
  }

  public String getName() {
    return name;
  }

  public String getNormalizedName() {
    return normalizedName;
  }
}
