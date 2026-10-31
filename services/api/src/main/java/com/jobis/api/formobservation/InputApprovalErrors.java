package com.jobis.api.formobservation;

import com.jobis.api.careermaterial.MaterialException;
import com.jobis.api.common.api.ApiError;
import com.jobis.api.coverletter.CoverLetterService;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice(assignableTypes={InputApprovalController.class,InputAgentController.class,InputJobController.class,InputJobAgentController.class,DraftApprovalController.class,DraftAgentController.class})
public class InputApprovalErrors {
  @ExceptionHandler(com.jobis.api.applicationprofile.ApplicationProfileService.Failure.class) ResponseEntity<?> profile(com.jobis.api.applicationprofile.ApplicationProfileService.Failure e) {return error(e.status,e.code);}
  @ExceptionHandler(FormWorkspaceService.Failure.class) ResponseEntity<?> failure(FormWorkspaceService.Failure e) { return error(e.status,e.code); }
  @ExceptionHandler(CoverLetterService.Failure.class) ResponseEntity<?> answer(CoverLetterService.Failure e) { return error(e.status(),e.code()); }
  @ExceptionHandler(MaterialException.class) ResponseEntity<?> file(MaterialException e) { return error(e.getStatus().value(),e.getCode()); }
  @ExceptionHandler(DataAccessException.class) ResponseEntity<?> storage() { return error(503,"INPUT_APPROVAL_STORAGE_UNAVAILABLE"); }
  private ResponseEntity<?> error(int status,String code) { return ResponseEntity.status(status).header("Cache-Control","private, no-store").body(ApiError.of(code,"현재 양식과 승인 자료, PC 연결 상태를 다시 확인해 주세요.")); }
}
