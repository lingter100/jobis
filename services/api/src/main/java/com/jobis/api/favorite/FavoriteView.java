package com.jobis.api.favorite;

import java.time.Instant;
import java.util.List;

public record FavoriteView(
    String postingId,
    String title,
    String companyName,
    Instant deadlineAt,
    Instant createdAt,
    String availability,
    List<String> postingAliases) {
  public FavoriteView {
    postingAliases = List.copyOf(postingAliases);
  }

  public FavoriteView(
      String postingId,
      String title,
      String companyName,
      Instant deadlineAt,
      Instant createdAt,
      String availability) {
    this(postingId, title, companyName, deadlineAt, createdAt, availability, List.of(postingId));
  }
}
