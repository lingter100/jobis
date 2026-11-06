package com.jobis.api.coverletter;

import java.time.Instant;
import java.util.List;

public record CoverLetterView(
    String id,
    String ownerId,
    long revision,
    String title,
    String jobPostingId,
    String positionId,
    List<CoverLetterInput.Item> items,
    Instant createdAt,
    Instant updatedAt) {
  public record Summary(String id, String ownerId, long revision, String title,
      String jobPostingId, String positionId, int itemCount, Instant createdAt, Instant updatedAt) {}
}
