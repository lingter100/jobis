package com.jobis.api.careermaterial;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/career-materials")
public class MaterialController {
  private final MaterialService service;
  private final MaterialPurgeService purge;

  public MaterialController(MaterialService service, MaterialPurgeService purge) {
    this.service = service;
    this.purge = purge;
  }

  @GetMapping
  List<MaterialView> list(
      @AuthenticationPrincipal AuthenticatedMember member,
      @RequestParam(defaultValue = "false") boolean deleted) {
    return service.list(member.id(), deleted);
  }

  @GetMapping("/{id}")
  MaterialView get(@AuthenticationPrincipal AuthenticatedMember member, @PathVariable UUID id) {
    return service.get(member.id(), id.toString());
  }

  @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  ResponseEntity<MaterialView> create(
      @AuthenticationPrincipal AuthenticatedMember member,
      @Valid @RequestPart("metadata") MaterialInput input,
      @RequestPart("file") MultipartFile file) {
    return ResponseEntity.status(HttpStatus.CREATED).body(service.create(member.id(), input, file));
  }

  @PatchMapping("/{id}")
  MaterialView update(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable UUID id,
      @Valid @RequestBody MaterialInput input) {
    return service.update(member.id(), id, input);
  }

  @PostMapping(value = "/{id}/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  MaterialView replace(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable UUID id,
      @Valid @RequestPart("metadata") MaterialInput.Replacement input,
      @RequestPart("file") MultipartFile file) {
    return service.replace(member.id(), id, input, file);
  }

  @GetMapping("/{id}/versions")
  List<MaterialView.FileView> versions(
      @AuthenticationPrincipal AuthenticatedMember member, @PathVariable UUID id) {
    return service.versions(member.id(), id);
  }

  @DeleteMapping("/{id}")
  ResponseEntity<Void> delete(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable UUID id,
      @RequestParam long revision) {
    service.delete(member.id(), id, revision);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/{id}/restore")
  MaterialView restore(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable UUID id,
      @RequestParam long revision) {
    return service.restore(member.id(), id, revision);
  }

  @DeleteMapping("/{id}/permanent")
  ResponseEntity<Void> deletePermanently(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable UUID id,
      @RequestParam long revision) {
    purge.deletePermanently(member.id(), id, revision);
    return ResponseEntity.noContent().build();
  }

  @GetMapping("/{id}/files/{fileId}")
  void download(
      @AuthenticationPrincipal AuthenticatedMember member,
      @PathVariable UUID id,
      @PathVariable UUID fileId,
      @RequestParam(defaultValue = "false") boolean inline,
      HttpServletResponse response)
      throws IOException {
    try (var download = service.download(member.id(), id, fileId)) {
      var file = download.metadata();
      response.setContentType(file.mimeType());
      response.setContentLengthLong(file.sizeBytes());
      response.setHeader(
          HttpHeaders.CONTENT_DISPOSITION,
          ContentDisposition.builder(inline ? "inline" : "attachment")
              .filename(file.name(), StandardCharsets.UTF_8)
              .build()
              .toString());
      response.setHeader(HttpHeaders.CACHE_CONTROL, "private, no-store");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader(
          "Content-Security-Policy", "sandbox; default-src 'none'; frame-ancestors 'self'");
      response.setHeader("Referrer-Policy", "no-referrer");
      response.getOutputStream().write(download.content().bytes());
    }
  }

  @ExceptionHandler(MaterialException.class)
  ResponseEntity<ApiError> materialError(MaterialException e) {
    return ResponseEntity.status(e.getStatus()).body(ApiError.of(e.getCode(), e.getMessage()));
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  ResponseEntity<ApiError> conflict() {
    return materialError(MaterialService.conflict());
  }

  @ExceptionHandler(DataAccessException.class)
  ResponseEntity<ApiError> storageFailure() {
    return materialError(MaterialStorage.unavailable());
  }

  @ExceptionHandler(MaxUploadSizeExceededException.class)
  ResponseEntity<ApiError> tooLarge() {
    return materialError(MaterialStorage.tooLarge());
  }

  @ExceptionHandler(MultipartException.class)
  ResponseEntity<ApiError> malformedUpload() {
    return materialError(MaterialStorage.invalid("첨부 요청을 확인해 주세요."));
  }
}
