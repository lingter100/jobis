package com.jobis.api.careermaterial;

import jakarta.validation.constraints.*;
import java.net.URI;
import java.time.LocalDate;
import java.util.UUID;

public record MaterialInput(
    @NotNull UUID id,
    @NotNull Category category,
    @NotBlank @Size(max = 200) String title,
    @Size(max = 200) String issuer,
    LocalDate occurredOn,
    LocalDate expiresOn,
    @Size(max = 200) String credentialNumber,
    @Size(max = 5000) String description,
    @Size(max = 2000) String linkUrl,
    boolean isPrimary,
    @NotNull @PositiveOrZero Long revision) {
  public enum Category {
    CERTIFICATE,
    LANGUAGE_TEST,
    PHOTO,
    AWARD,
    PORTFOLIO,
    RESUME,
    CAREER_STATEMENT,
    EMPLOYMENT_PROOF,
    COVER_LETTER,
    TRANSCRIPT,
    GRADUATION,
    MILITARY,
    EDUCATION,
    OTHER
  }

  @AssertTrue(message = "만료일은 취득·수상일보다 빠를 수 없습니다.")
  public boolean isPeriodValid() {
    return occurredOn == null || expiresOn == null || !expiresOn.isBefore(occurredOn);
  }

  @AssertTrue(message = "대표 자료 지정은 증명사진만 가능합니다.")
  public boolean isPrimaryValid() {
    return !isPrimary || category == Category.PHOTO;
  }

  @AssertTrue(message = "링크는 올바른 http 또는 https 주소를 입력해 주세요.")
  public boolean isLinkValid() {
    if (linkUrl == null || linkUrl.isBlank()) return true;
    try {
      URI uri = URI.create(linkUrl.trim());
      return ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
          && uri.getHost() != null
          && uri.getUserInfo() == null;
    } catch (IllegalArgumentException e) {
      return false;
    }
  }

  public record Replacement(@NotNull UUID id, @NotNull @PositiveOrZero Long revision) {}
}
