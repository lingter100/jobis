package com.jobis.api.faq;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/** FAQ 항목. 삭제하지 않고 게시 여부로 사용자 화면 노출을 정한다. */
@Entity
@Table(name = "faq")
public class Faq {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  private FaqCategory category;

  @Column(nullable = false, length = 300)
  private String question;

  @Column(nullable = false, columnDefinition = "TEXT")
  private String answer;

  @Column(name = "sort_order", nullable = false)
  private short sortOrder;

  @Column(nullable = false)
  private boolean published;

  @Column(name = "created_by", nullable = false)
  private Long createdBy;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  protected Faq() {}

  public Faq(
      FaqCategory category,
      String question,
      String answer,
      boolean published,
      short sortOrder,
      Long createdBy,
      Instant now) {
    this.category = category;
    this.question = question;
    this.answer = answer;
    this.published = published;
    this.sortOrder = sortOrder;
    this.createdBy = createdBy;
    this.createdAt = now;
    this.updatedAt = now;
  }

  public void edit(
      FaqCategory category, String question, String answer, boolean published, Instant now) {
    this.category = category;
    this.question = question;
    this.answer = answer;
    this.published = published;
    this.updatedAt = now;
  }

  public void moveTo(short sortOrder, Instant now) {
    this.sortOrder = sortOrder;
    this.updatedAt = now;
  }

  public Long getId() {
    return id;
  }

  public FaqCategory getCategory() {
    return category;
  }

  public String getQuestion() {
    return question;
  }

  public String getAnswer() {
    return answer;
  }

  public short getSortOrder() {
    return sortOrder;
  }

  public boolean isPublished() {
    return published;
  }

  public Instant getUpdatedAt() {
    return updatedAt;
  }
}
