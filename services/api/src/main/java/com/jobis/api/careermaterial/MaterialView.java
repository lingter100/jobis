package com.jobis.api.careermaterial;

import java.time.Instant;
import java.time.LocalDate;

public record MaterialView(
    String id,
    MaterialInput.Category category,
    String title,
    String issuer,
    LocalDate occurredOn,
    LocalDate expiresOn,
    String credentialNumber,
    String description,
    String linkUrl,
    boolean isPrimary,
    long revision,
    Instant createdAt,
    Instant updatedAt,
    Instant deletedAt,
    Instant purgeAfter,
    FileView currentFile,
    int versionCount) {
  public record FileView(
      String id,
      String name,
      String mimeType,
      long sizeBytes,
      String sha256,
      int version,
      Instant createdAt) {}
}
