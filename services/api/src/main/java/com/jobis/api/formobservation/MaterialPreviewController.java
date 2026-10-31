package com.jobis.api.formobservation;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.careermaterial.MaterialException;
import com.jobis.api.coverletter.CoverLetterService;
import com.jobis.api.common.api.ApiError;
import jakarta.validation.Valid;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/automation-material-previews")
public class MaterialPreviewController {
  private final MaterialPreviewService service;
  public MaterialPreviewController(MaterialPreviewService service) { this.service=service; }
  @GetMapping("/catalog") ResponseEntity<?> catalog(@AuthenticationPrincipal AuthenticatedMember member,@RequestParam String expectedOwnerId) {
    return ResponseEntity.ok().header("Cache-Control","private, no-store").body(service.catalog(member.id(),expectedOwnerId));
  }
  @PostMapping ResponseEntity<?> preview(@AuthenticationPrincipal AuthenticatedMember member,@Valid @RequestBody MaterialPreviewService.Input input) {
    return ResponseEntity.ok().header("Cache-Control","private, no-store").body(service.preview(member.id(),input));
  }
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<?> failure(FormWorkspaceService.Failure e) {
    return error(e.status,e.code,"선택한 공고·직무와 최신 자료를 다시 확인해 주세요.");
  }
  @ExceptionHandler(CoverLetterService.Failure.class) ResponseEntity<?> answerFailure(CoverLetterService.Failure e) { return error(e.status(),e.code(),e.getMessage()); }
  @ExceptionHandler(MaterialException.class) ResponseEntity<?> fileFailure(MaterialException e) { return error(e.getStatus().value(),e.getCode(),e.getMessage()); }
  @ExceptionHandler(com.jobis.api.applicationprofile.ApplicationProfileService.Failure.class) ResponseEntity<?> profileFailure(com.jobis.api.applicationprofile.ApplicationProfileService.Failure e) {return error(e.status,e.code,e.getMessage());}
  @ExceptionHandler(DataAccessException.class) ResponseEntity<?> unavailable() { return error(503,"MATERIAL_SOURCE_UNAVAILABLE","자료 저장소에 연결하지 못했습니다. 다시 확인해 주세요."); }
  private ResponseEntity<?> error(int status,String code,String message) {
    return ResponseEntity.status(status).header("Cache-Control","private, no-store").body(ApiError.of(code,message));
  }
}
