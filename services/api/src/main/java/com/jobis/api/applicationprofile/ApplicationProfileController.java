package com.jobis.api.applicationprofile;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.api.ApiError;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/application-profile")
public class ApplicationProfileController {
  private final ApplicationProfileService service;
  public ApplicationProfileController(ApplicationProfileService service) {this.service=service;}
  @ModelAttribute void privateResponse(HttpServletResponse response) {response.setHeader("Cache-Control","private, no-store");}
  @GetMapping("/schema") List<ApplicationProfileSchema.Section> schema() {return ApplicationProfileSchema.SECTIONS;}
  @GetMapping ApplicationProfileView get(@AuthenticationPrincipal AuthenticatedMember member,@RequestParam String expectedOwnerId) {return service.get(member.id(),expectedOwnerId);}
  @PutMapping ApplicationProfileView save(@AuthenticationPrincipal AuthenticatedMember member,@Valid @RequestBody ApplicationProfileInput input) {return service.save(member.id(),input);}
  @ExceptionHandler(ApplicationProfileService.Failure.class) ResponseEntity<ApiError> failure(ApplicationProfileService.Failure e) {return ResponseEntity.status(e.status).body(ApiError.of(e.code,e.getMessage()));}
  @ExceptionHandler(DataAccessException.class) ResponseEntity<ApiError> unavailable() {return ResponseEntity.status(503).body(ApiError.of("PROFILE_UNAVAILABLE","저장소에 연결할 수 없습니다. 작성 내용을 보관하고 다시 확인해 주세요."));}
}
