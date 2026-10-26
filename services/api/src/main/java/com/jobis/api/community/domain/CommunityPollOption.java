package com.jobis.api.community.domain;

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

@Entity
@Table(name = "community_poll_option")
public class CommunityPollOption {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "post_id", nullable = false)
  private CommunityPost post;

  @Column(name = "sort_order", nullable = false)
  private short sortOrder;

  @Column(nullable = false, length = 100)
  private String label;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  protected CommunityPollOption() {}

  public CommunityPollOption(CommunityPost post, short sortOrder, String label, Instant now) {
    this.post = post;
    this.sortOrder = sortOrder;
    this.label = label;
    this.createdAt = now;
  }

  public Long getId() {
    return id;
  }

  public CommunityPost getPost() {
    return post;
  }

  public short getSortOrder() {
    return sortOrder;
  }

  public String getLabel() {
    return label;
  }
}
