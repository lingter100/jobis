package com.jobis.api.faq;

import java.time.Instant;

/** FAQ 응답 형식. 사용자 응답에는 게시 여부·작성자를 넣지 않는다. */
public final class FaqViews {

  private FaqViews() {}

  public record FaqItem(Long id, FaqCategory category, String question, String answer) {
    static FaqItem from(Faq faq) {
      return new FaqItem(faq.getId(), faq.getCategory(), faq.getQuestion(), faq.getAnswer());
    }
  }

  public record AdminFaqItem(
      Long id,
      FaqCategory category,
      String question,
      String answer,
      int sortOrder,
      boolean published,
      Instant updatedAt) {
    static AdminFaqItem from(Faq faq) {
      return new AdminFaqItem(
          faq.getId(),
          faq.getCategory(),
          faq.getQuestion(),
          faq.getAnswer(),
          faq.getSortOrder(),
          faq.isPublished(),
          faq.getUpdatedAt());
    }
  }
}
