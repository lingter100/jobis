package com.jobis.api.formobservation;

import java.util.List;
import java.util.Map;
import java.util.Objects;

/** 원래 실패 영수증을 보존하고 같은 live 세션의 후속 읽기 확인만 검증한다. */
final class WebActionEffectRecheck {
  private WebActionEffectRecheck() {}
  private static void require(boolean valid) {
    if(!valid)throw new FormWorkspaceService.Failure(409,"WEB_ACTION_EFFECT_RECHECK_CHANGED");
  }
  static void validate(String origin,Map<String,Object> lease,WebActionResumeInput.EffectRecheck proof) {
    if("same_live_untransferred_file".equals(proof.verification())){validateUntransferredFile(origin,lease,proof);return;}
    if("same_live_transferred_file_bytes".equals(proof.verification())){validateTransferredFile(origin,lease,proof);return;}
    if(List.of("same_live_selected_value","same_live_rejected_option","same_live_rejected_value").contains(proof.verification())){validateSelection(origin,lease,proof);return;}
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
    require(proof.fileReferenceSha256()!=null&&proof.fieldBindingSha256()==null&&receipt.get("protocolUpload") instanceof Map<?,?>&&receipt.get("networkFailure") instanceof Map<?,?>);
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
  private static void validateSelection(String origin,Map<String,Object> lease,WebActionResumeInput.EffectRecheck proof) {
    var receipt=proof.receipt();
    boolean invalidValue="same_live_rejected_value".equals(proof.verification());
    boolean rejected=invalidValue||"same_live_rejected_option".equals(proof.verification());
    if(invalidValue)require("fill".equals(receipt.get("action"))&&List.of("PC_INPUT_NUMBER_INVALID","PC_INPUT_DATE_INVALID","PC_INPUT_DATE_PRECISION_REQUIRED").contains(receipt.get("errorCode")));
    if(rejected)require((invalidValue||"select".equals(receipt.get("action"))&&"PC_INPUT_OPTION_REQUIRES_REVIEW".equals(receipt.get("errorCode"))
        ||"fill".equals(receipt.get("action"))&&"PC_INPUT_SEARCH_REQUIRES_REVIEW".equals(receipt.get("errorCode")))
        &&FormWorkspaceService.hash("").equals(proof.stateSha256())&&!Boolean.TRUE.equals(receipt.get("verified")));
    require("https://wins21.recruiter.co.kr".equals(origin)&&"needs_review".equals(lease.get("state"))
        &&List.of("fill","select").contains(lease.get("action_name"))&&lease.get("material_set_json")==null
        &&lease.get("plan_hash") instanceof String&&lease.get("material_ref") instanceof String ref&&ref.startsWith("profile:")
        &&proof.fileReferenceSha256()==null&&proof.fieldBindingSha256()!=null&&Boolean.FALSE.equals(proof.writeAttempted())
        &&FormWorkspaceService.hash(receipt).equals(lease.get("result_hash"))
        &&Objects.equals(receipt.get("operationId"),lease.get("operation_id"))&&Objects.equals(receipt.get("action"),lease.get("action_name"))
        &&Objects.equals(receipt.get("materialRef"),lease.get("material_ref"))&&Objects.equals(receipt.get("elementRef"),lease.get("element_ref"))
        &&Objects.equals(proof.sourceSha256(),lease.get("material_hash"))&&Objects.equals(receipt.get("sourceSha256"),proof.sourceSha256())
        &&"needs_review".equals(receipt.get("status"))&&(rejected||"PC_EXACT_FILL_MISMATCH".equals(receipt.get("errorCode"))
          ||"select".equals(receipt.get("action"))&&"PC_GENERIC_ACTION_UNCONFIRMED".equals(receipt.get("errorCode")))
        &&Boolean.TRUE.equals(receipt.get("writeAttempted"))&&Boolean.FALSE.equals(receipt.get("submissionAuthorized"))
        &&!Boolean.TRUE.equals(receipt.get("saveRequested"))&&!Boolean.TRUE.equals(receipt.get("stepSaveRequested"))
        &&!receipt.containsKey("network")&&!receipt.containsKey("networkFailure")&&!receipt.containsKey("fileMaterials"));
    require(lease.get("request_grants_json") instanceof String);
    var grants=FormObservationValidator.read((String)lease.get("request_grants_json"));
    require(List.of().equals(grants.getOrDefault("requests",List.of()))
        &&receipt.get("sourceScopeKey") instanceof String&&Objects.equals(receipt.get("sourceScopeKey"),grants.get("sourceScopeKey")));
  }
  private static boolean zero(Object value){return value instanceof Number n&&n.doubleValue()==0;}
  private static void validateTransferredFile(String origin,Map<String,Object> lease,WebActionResumeInput.EffectRecheck proof) {
    var receipt=proof.receipt();
    require("https://wins21.recruiter.co.kr".equals(origin)&&"needs_review".equals(lease.get("state"))
        &&"upload".equals(lease.get("action_name"))&&lease.get("material_set_json")==null
        &&lease.get("plan_hash") instanceof String&&lease.get("material_ref") instanceof String ref&&ref.startsWith("file:")
        &&proof.fileReferenceSha256()!=null&&proof.fieldBindingSha256()!=null&&Boolean.FALSE.equals(proof.writeAttempted())
        &&!FormWorkspaceService.hash(List.of()).equals(proof.stateSha256())
        &&FormWorkspaceService.hash(receipt).equals(lease.get("result_hash"))
        &&Objects.equals(receipt.get("operationId"),lease.get("operation_id"))&&"upload".equals(receipt.get("action"))
        &&Objects.equals(receipt.get("materialRef"),lease.get("material_ref"))&&Objects.equals(receipt.get("elementRef"),lease.get("element_ref"))
        &&Objects.equals(proof.sourceSha256(),lease.get("material_hash"))&&Objects.equals(receipt.get("sourceSha256"),proof.sourceSha256())
        &&"needs_review".equals(receipt.get("status"))&&"PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED".equals(receipt.get("errorCode"))
        &&Boolean.TRUE.equals(receipt.get("writeAttempted"))&&Boolean.FALSE.equals(receipt.get("submissionAuthorized"))
        &&(!receipt.containsKey("verified")||Boolean.FALSE.equals(receipt.get("verified")))
        &&(!receipt.containsKey("uploadCompleteVerified")||Boolean.FALSE.equals(receipt.get("uploadCompleteVerified")))
        &&!receipt.containsKey("saveRequested")&&!receipt.containsKey("stepSaveRequested")
        &&!receipt.containsKey("network")&&!receipt.containsKey("networkFailure")&&!receipt.containsKey("protocolUpload")&&!receipt.containsKey("fileMaterials"));
    require(lease.get("request_grants_json") instanceof String);
    var metadata=FormObservationValidator.read((String)lease.get("request_grants_json"));
    require(metadata.get("requests") instanceof List<?> requests&&requests.size()==1&&requests.getFirst() instanceof Map<?,?>);
    var grant=(Map<?,?>)((List<?>)metadata.get("requests")).getFirst();
    String endpoint="https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/upload/resume?systemResumeItemSn=";
    require("POST".equals(grant.get("method"))&&"file_upload".equals(grant.get("effect"))
        &&List.of(proof.sourceSha256()).equals(grant.get("materialHashes"))
        &&List.of(FormObservationValidator.hash(endpoint+"143"),FormObservationValidator.hash(endpoint+"9001")).contains(grant.get("urlSha256"))
        &&grant.get("protocol") instanceof Map<?,?>&&!grant.containsKey("recovery"));
    var protocol=(Map<?,?>)grant.get("protocol");
    // 허가 발급 때 검증된 원래 관찰 페이지와 같은 해시를 요구한다. 주소 원문을 복구하거나 새 전송을 허가하지 않는다.
    require("mrs-step.v1".equals(protocol.get("adapter"))&&"upload_file".equals(protocol.get("stage"))
        &&proof.fieldBindingSha256().equals(protocol.get("fieldBindingSha256"))
        &&metadata.get("pageUrlSha256") instanceof String pageHash&&pageHash.matches("[a-f0-9]{64}")
        &&pageHash.equals(protocol.get("pageUrlSha256"))
        &&!protocol.containsKey("principalSha256")&&!protocol.containsKey("beforeFormSha256")&&!protocol.containsKey("afterFormSha256"));
  }
  private static void validateUntransferredFile(String origin,Map<String,Object> lease,WebActionResumeInput.EffectRecheck proof) {
    var receipt=proof.receipt();
    require("https://wins21.recruiter.co.kr".equals(origin)&&"needs_review".equals(lease.get("state"))
        &&"upload".equals(lease.get("action_name"))&&lease.get("material_set_json")==null
        &&lease.get("plan_hash") instanceof String&&lease.get("material_ref") instanceof String
        &&proof.fileReferenceSha256()==null&&proof.fieldBindingSha256()!=null&&Boolean.FALSE.equals(proof.writeAttempted())
        &&FormWorkspaceService.hash(List.of()).equals(proof.stateSha256())
        &&FormWorkspaceService.hash(receipt).equals(lease.get("result_hash"))
        &&Objects.equals(receipt.get("operationId"),lease.get("operation_id"))&&"upload".equals(receipt.get("action"))
        &&Objects.equals(receipt.get("materialRef"),lease.get("material_ref"))&&Objects.equals(receipt.get("elementRef"),lease.get("element_ref"))
        &&Objects.equals(proof.sourceSha256(),lease.get("material_hash"))&&Objects.equals(receipt.get("sourceSha256"),proof.sourceSha256())
        &&"needs_review".equals(receipt.get("status"))&&"PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED".equals(receipt.get("errorCode"))
        &&Boolean.TRUE.equals(receipt.get("writeAttempted"))&&Boolean.FALSE.equals(receipt.get("submissionAuthorized"))
        &&!Boolean.TRUE.equals(receipt.get("verified"))&&!Boolean.TRUE.equals(receipt.get("uploadCompleteVerified"))
        &&!Boolean.TRUE.equals(receipt.get("saveRequested"))&&!Boolean.TRUE.equals(receipt.get("stepSaveRequested"))
        &&!receipt.containsKey("network")&&!receipt.containsKey("networkFailure")&&!receipt.containsKey("protocolUpload")&&!receipt.containsKey("fileMaterials"));
    // 본문 전송 허가가 단 한 번이라도 발급됐다면 미전송으로 간주할 수 없다.
    require(lease.get("request_grants_json") instanceof String);
    var grants=FormObservationValidator.read((String)lease.get("request_grants_json"));
    require(List.of().equals(grants.get("requests")));
  }
}
