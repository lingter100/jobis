package com.jobis.api.posting;

import java.time.Instant;
import java.util.List;

/** 공개 공고 목록에서 확인한 식별자와 표시 정보만 보관한다. */
public record PostingSummary(
    String id,
    String companyName,
    String title,
    Instant deadlineAt,
    boolean rolling,
    List<String> aliases) {
  public PostingSummary {
    aliases = List.copyOf(aliases);
  }

  public PostingSummary(
      String id, String companyName, String title, Instant deadlineAt, boolean rolling) {
    this(id, companyName, title, deadlineAt, rolling, List.of(id));
  }
}
