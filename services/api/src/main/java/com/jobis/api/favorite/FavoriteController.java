package com.jobis.api.favorite;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import com.jobis.api.posting.PostingCatalogUnavailableException;
import java.util.List;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/favorites")
public class FavoriteController {
  private final FavoriteService service;

  public FavoriteController(FavoriteService service) {
    this.service = service;
  }

  public record Favorites(List<FavoriteView> items, int total) {}

  @GetMapping
  Favorites list(@AuthenticationPrincipal AuthenticatedMember member) {
    var items = service.list(member.id());
    return new Favorites(items, items.size());
  }

  @PutMapping("/{postingId}")
  FavoriteView put(
      @AuthenticationPrincipal AuthenticatedMember member, @PathVariable String postingId) {
    return service.put(member.id(), postingId);
  }

  @DeleteMapping("/{postingId}")
  ResponseEntity<Void> delete(
      @AuthenticationPrincipal AuthenticatedMember member, @PathVariable String postingId) {
    service.delete(member.id(), postingId);
    return ResponseEntity.noContent().build();
  }

  @ExceptionHandler(PostingCatalogUnavailableException.class)
  ResponseEntity<ApiError> unavailable() {
    return ResponseEntity.status(503)
        .body(ApiError.of("POSTING_CATALOG_UNAVAILABLE", "공고 정보를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요."));
  }

  @ExceptionHandler(ResponseStatusException.class)
  ResponseEntity<ApiError> invalid(ResponseStatusException error) {
    String code =
        error.getStatusCode().value() == 404 ? "POSTING_NOT_FOUND" : "FAVORITE_REQUEST_FAILED";
    return ResponseEntity.status(error.getStatusCode()).body(ApiError.of(code, error.getReason()));
  }

  @ExceptionHandler(DataAccessException.class)
  ResponseEntity<ApiError> storageError() {
    return ResponseEntity.status(503)
        .body(ApiError.of("FAVORITE_STORAGE_UNAVAILABLE", "즐겨찾기 저장소에 연결하지 못했습니다. 다시 조회해 주세요."));
  }
}
