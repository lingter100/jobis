package com.jobis.api.formobservation;

import java.util.List;
import java.util.Map;
import java.util.Objects;

/** 외부 전송 없이 재사용한 파일의 표시만 확인된 뒤 선택적 인증 조회로 중단된 경우의 읽기 재확인. */
final class WebActionEffectRecheck {
  private WebActionEffectRecheck() {}
  private static void require(boolean valid) {
    if(!valid)throw new FormWorkspaceService.Failure(409,"WEB_ACTION_EFFECT_RECHECK_CHANGED");
  }
  static void validate(String origin,Map<String,Object> lease,WebActionResumeInput.EffectRecheck proof) {
    require("https://wins21.recruiter.co.kr".equals(origin)&&"needs_review".equals(lease.get("state"))
        &&"upload".equals(lease.get("action_name"))&&lease.get("material_set_json")==null);
    var receipt=proof.receipt();
    require(FormWorkspaceService.hash(receipt).equals(lease.get("result_hash"))
        &&Objects.equals(receipt.get("operationId"),lease.get("operation_id"))
        &&Objects.equals(proof.sourceSha256(),lease.get("material_hash"))
        &&Objects.equals(receipt.get("sourceSha256"),proof.sourceSha256())
        &&proof.stateSha256().equals(receipt.get("afterStateSha256"))
        &&Boolean.FALSE.equals(proof.writeAttempted())&&"same_live_file_bytes".equals(proof.verification())
        &&"needs_review".equals(receipt.get("status"))&&Boolean.TRUE.equals(receipt.get("verified"))
        &&Boolean.TRUE.equals(receipt.get("uploadCompleteVerified"))&&Boolean.FALSE.equals(receipt.get("submissionAuthorized"))
        &&!Boolean.TRUE.equals(receipt.get("saveRequested"))&&!Boolean.TRUE.equals(receipt.get("stepSaveRequested"))
        &&!receipt.containsKey("network")&&"PC_GENERIC_REQUEST_BLOCKED_OR_EXPIRED".equals(receipt.get("errorCode")));
    require(receipt.get("protocolUpload") instanceof Map<?,?>&&receipt.get("networkFailure") instanceof Map<?,?>);
    var upload=(Map<?,?>)receipt.get("protocolUpload");var failure=(Map<?,?>)receipt.get("networkFailure");
    require(Boolean.TRUE.equals(upload.get("reusedReference"))&&zero(upload.get("externalUploadRequests"))
        &&proof.fileReferenceSha256().equals(upload.get("referenceSha256"))
        &&proof.sourceSha256().equals(upload.get("sourceSha256"))&&proof.sourceSha256().equals(upload.get("inputSourceSha256"))
        &&List.of("PC_LOGIN_EXPIRED").equals(failure.get("blockedReasons"))
        &&Boolean.FALSE.equals(failure.get("ended"))&&Boolean.FALSE.equals(failure.get("expired"))
        &&zero(failure.get("browserPending"))&&zero(failure.get("pendingRequests"))
        &&zero(failure.get("blockedExternalRequests"))&&zero(failure.get("blockedAuthenticationRequests")));
    if(lease.get("request_grants_json") instanceof String encoded) {
      var grants=FormObservationValidator.read(encoded);
      require(List.of().equals(grants.getOrDefault("requests",List.of())));
    }
  }
  private static boolean zero(Object value){return value instanceof Number n&&n.doubleValue()==0;}
}
