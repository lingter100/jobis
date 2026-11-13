package com.jobis.api.formobservation;

import java.util.*;

/** 새 승인에서 사용할 미저장 증거만 고른다. 원래 실패 영수증과 lease 상태는 변경하지 않는다. */
final class WebActionProgramRecovery {
  private WebActionProgramRecovery() {}
  private static void require(boolean valid,int status,String code){if(!valid)throw new FormWorkspaceService.Failure(status,code);}
  private static Map<String,Object> metadata(Map<String,Object> lease){
    return lease.get("request_grants_json") instanceof String encoded?FormObservationValidator.read(encoded):Map.of();
  }
  @SuppressWarnings("unchecked")
  static List<Map<String,Object>> mrsLeases(String origin,List<Map<String,Object>> leases,List<Map<String,Object>> resumes,WebActionProgramInput.Recovery recovery){
    String pageHash=FormObservationValidator.hash(recovery.pageUrl());var savedPages=new HashSet<String>();
    var savedSteps=new HashMap<String,WebActionResumeInput.SavedStep>();
    var effectiveAcknowledgements=new HashSet<String>();
    for(var resume:resumes){var proof=FormObservationValidator.read((String)resume.get("proof_json"));
      for(var value:(List<Map<String,Object>>)proof.getOrDefault("savedSteps",List.of())){
        var receipt=(Map<String,Object>)value.get("receipt");var step=new WebActionResumeInput.SavedStep(receipt,(Map<String,Object>)value.get("readback"));
        savedSteps.put((String)receipt.get("operationId"),step);
      }
      for(var value:(List<Map<String,Object>>)proof.getOrDefault("effectRechecks",List.of())){
        var receipt=(Map<String,Object>)value.get("receipt");String operation=(String)receipt.get("operationId");
        var fields=recovery.fields().stream().filter(field->field.operationId().equals(operation)).toList();if(fields.isEmpty())continue;
        var matching=leases.stream().filter(lease->operation.equals(lease.get("operation_id"))).toList();
        require(matching.size()==1&&"verified".equals(matching.getFirst().get("state")),409,"WEB_ACTION_PRIOR_ACTION_UNCONFIRMED");
        var original=new LinkedHashMap<>(matching.getFirst());original.put("state","needs_review");
        var recheck=new WebActionResumeInput.EffectRecheck(receipt,(String)value.get("stateSha256"),(String)value.get("sourceSha256"),
            (String)value.get("fileReferenceSha256"),(String)value.get("fieldBindingSha256"),(String)value.get("verification"),(Boolean)value.get("writeAttempted"));
        WebActionEffectRecheck.validate(origin,original,recheck);var field=fields.getFirst();
        require((recheck.fieldBindingSha256()==null||recheck.fieldBindingSha256().equals(field.fieldBindingSha256()))
            &&(recheck.fileReferenceSha256()==null||recheck.fileReferenceSha256().equals(field.fileReferenceSha256())),422,"WEB_ACTION_RECOVERY_ACK_CHANGED");
        effectiveAcknowledgements.add(operation);
      }
    }
    for(var lease:leases){var metadata=metadata(lease);var grants=(List<Map<String,Object>>)metadata.getOrDefault("requests",List.of());
      if(grants.stream().noneMatch(g->"draft_save".equals(g.get("effect"))))continue;
      // 같은 단계의 저장 허가가 있었다면 응답 유무와 관계없이 새 저장 복구로 돌리지 않는다.
      require(!pageHash.equals(metadata.get("pageUrlSha256")),409,"WEB_ACTION_RECOVERY_ALREADY_SAVED");
      var step=savedSteps.get(lease.get("operation_id"));require(step!=null,409,"WEB_ACTION_RECOVERY_ALREADY_SAVED");
      WebActionSavedStep.validate(origin,lease,step);
      var manifest=(Map<?,?>)step.readback().get("manifest");
      require(recovery.principalSha256().equals(manifest.get("principalSha256")),422,"WEB_ACTION_RECOVERY_SCOPE_CHANGED");
      savedPages.add((String)metadata.get("pageUrlSha256"));
    }
    var result=new ArrayList<Map<String,Object>>();
    for(var lease:WebActionReadbackScope.applied(origin,leases,resumes)){
      var metadata=metadata(lease);var grants=(List<Map<String,Object>>)metadata.getOrDefault("requests",List.of());
      if("prepared".equals(lease.get("state"))&&lease.get("plan_hash")==null&&lease.get("result_hash")==null&&grants.isEmpty())continue;
      boolean failedFile="needs_review".equals(lease.get("state"))&&"upload".equals(lease.get("action_name"))&&pageHash.equals(metadata.get("pageUrlSha256"));
      require(("verified".equals(lease.get("state"))||failedFile)&&lease.get("result_hash") instanceof String,409,"WEB_ACTION_PRIOR_ACTION_UNCONFIRMED");
      if(lease.get("material_ref")==null)continue;
      if(pageHash.equals(metadata.get("pageUrlSha256")))result.add(lease);
      else require(savedPages.contains(metadata.get("pageUrlSha256")),422,"WEB_ACTION_RECOVERY_SCOPE_CHANGED");
    }
    for(var field:recovery.fields())if(field.receipt()!=null&&"needs_review".equals(field.receipt().get("status"))&&!"upload".equals(field.receipt().get("action")))
      require(effectiveAcknowledgements.contains(field.operationId()),409,"WEB_ACTION_PRIOR_ACTION_UNCONFIRMED");
    return result;
  }
  @SuppressWarnings("unchecked")
  static void mrsField(long owner,String priorJob,Map<String,Object> lease,WebActionProgramInput.RecoveryField field,boolean file){
    var receipt=field.receipt();
    require(receipt!=null&&FormWorkspaceService.hash(receipt).equals(lease.get("result_hash"))
        &&String.valueOf(owner).equals(receipt.get("ownerId"))&&priorJob.equals(receipt.get("jobId"))
        &&field.operationId().equals(receipt.get("operationId"))&&field.materialRef().equals(receipt.get("materialRef"))
        &&field.sourceSha256().equals(receipt.get("sourceSha256"))&&Objects.equals(lease.get("action_name"),receipt.get("action"))
        &&Boolean.FALSE.equals(receipt.get("submissionAuthorized"))&&!Boolean.TRUE.equals(receipt.get("saveRequested"))
        &&!Boolean.TRUE.equals(receipt.get("stepSaveRequested")),422,"WEB_ACTION_RECOVERY_ACK_CHANGED");
    var metadata=metadata(lease);var grants=(List<Map<String,Object>>)metadata.getOrDefault("requests",List.of());
    if(!file){require(field.uploadEvidence()==null&&grants.isEmpty(),422,"WEB_ACTION_RECOVERY_KIND_CHANGED");return;}
    var evidence=field.uploadEvidence();
    require(evidence!=null&&"mrs-retained-upload.v1".equals(evidence.version())&&"retained_reference_bytes".equals(evidence.verification())
        &&Boolean.TRUE.equals(evidence.prepared())&&Boolean.TRUE.equals(evidence.dispatched())&&Boolean.TRUE.equals(evidence.uploaded())
        &&field.sourceSha256().equals(evidence.currentBytesSha256())&&field.fileReferenceSha256()!=null,422,"WEB_ACTION_RECOVERY_UPLOAD_UNCONFIRMED");
    require(grants.size()==1&&WebActionMrsProtocol.stage(grants.getFirst(),"upload_file"),422,"WEB_ACTION_RECOVERY_UPLOAD_UNCONFIRMED");
    var grant=grants.getFirst();var protocol=(Map<?,?>)grant.get("protocol");
    String endpoint="https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/upload/resume?systemResumeItemSn=";
    require("POST".equals(grant.get("method"))&&"file_upload".equals(grant.get("effect"))
        &&List.of(field.sourceSha256()).equals(grant.get("materialHashes"))
        &&List.of("143","9001","110802").stream().map(id->FormObservationValidator.hash(endpoint+id)).anyMatch(value->value.equals(grant.get("urlSha256")))
        &&field.fieldBindingSha256().equals(protocol.get("fieldBindingSha256"))
        &&Objects.equals(metadata.get("pageUrlSha256"),protocol.get("pageUrlSha256"))&&!grant.containsKey("recovery"),422,"WEB_ACTION_RECOVERY_UPLOAD_CHANGED");
    if("needs_review".equals(receipt.get("status"))){
      require("PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED".equals(receipt.get("errorCode"))&&Boolean.TRUE.equals(receipt.get("writeAttempted"))
          &&!Boolean.TRUE.equals(receipt.get("verified"))&&!Boolean.TRUE.equals(receipt.get("uploadCompleteVerified"))
          &&!receipt.containsKey("network")&&!receipt.containsKey("networkFailure")&&!receipt.containsKey("protocolUpload"),422,"WEB_ACTION_RECOVERY_UPLOAD_UNCONFIRMED");
    }else{
      require("verified".equals(lease.get("state"))&&Boolean.TRUE.equals(receipt.get("verified"))&&Boolean.TRUE.equals(receipt.get("uploadCompleteVerified"))
          &&receipt.get("protocolUpload") instanceof Map<?,?>,422,"WEB_ACTION_RECOVERY_UPLOAD_UNCONFIRMED");
      var upload=(Map<?,?>)receipt.get("protocolUpload");
      require(field.sourceSha256().equals(upload.get("sourceSha256"))&&field.fileReferenceSha256().equals(upload.get("referenceSha256")),422,"WEB_ACTION_RECOVERY_UPLOAD_CHANGED");
    }
  }
}
