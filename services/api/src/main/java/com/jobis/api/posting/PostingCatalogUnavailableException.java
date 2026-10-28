package com.jobis.api.posting;

public class PostingCatalogUnavailableException extends RuntimeException {
  public PostingCatalogUnavailableException() {
    super("공고 정보를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}
