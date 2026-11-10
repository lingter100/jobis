package com.jobis.api.formobservation;

import java.util.*;

/** 이전 단계 저장은 반복하지 않는다. 원래 ACK와 새 연결의 동일 저장 manifest만 대조한다. */
final class WebActionSavedStep {
  private WebActionSavedStep() {}
  private static void require(boolean valid){if(!valid)throw new FormWorkspaceService.Failure(409,"WEB_ACTION_SAVED_STEP_CHANGED");}
  static void validate(String origin,Map<String,Object> lease,WebActionResumeInput.SavedStep step) {
    require(step!=null&&"https://wins21.recruiter.co.kr".equals(origin)&&"verified".equals(lease.get("state"))&&"click".equals(lease.get("action_name")));
    var r=step.receipt();var b=step.readback();
    require(FormWorkspaceService.hash(r).equals(lease.get("result_hash"))&&Objects.equals(r.get("operationId"),lease.get("operation_id"))&&
        Boolean.TRUE.equals(r.get("stepSaveRequested"))&&Boolean.FALSE.equals(r.get("saveRequested"))&&Boolean.FALSE.equals(r.get("submissionAuthorized"))&&
        !r.containsKey("errorCode")&&"action_dispatched".equals(r.get("status"))&&"mrs-step-readback.v1".equals(b.get("schemaVersion"))&&
        "verified".equals(b.get("status"))&&Boolean.TRUE.equals(b.get("freshContext"))&&Integer.valueOf(0).equals(b.get("writeRequests"))&&
        "stored_values_and_file_references".equals(b.get("verificationLevel"))&&Boolean.FALSE.equals(b.get("wholeFormComplete")));
    var metadata=FormObservationValidator.read((String)lease.get("request_grants_json"));var grants=(List<?>)metadata.get("requests");
    require(grants.size()==1&&r.get("network") instanceof Map<?,?>);var grant=(Map<?,?>)grants.getFirst();var network=(Map<?,?>)r.get("network");
    require("draft_save".equals(grant.get("effect"))&&"PUT".equals(grant.get("method"))&&grant.get("protocol") instanceof Map<?,?>&&
        network.get("writeRequests") instanceof Number n&&n.intValue()==1&&network.get("requestHashes") instanceof List<?> hashes&&hashes.size()==1);
    var protocol=(Map<?,?>)grant.get("protocol");var actual=(Map<?,?>)((List<?>)network.get("requestHashes")).getFirst();
    require(b.get("manifest") instanceof Map<?,?>);var manifest=(Map<?,?>)b.get("manifest");
    // 전체 저장 명세 해시와 그 내부의 기존 양식·신원 해시는 서로 다른 범위다. 새 읽기 증명에서 함께 결합한다.
    require(manifest.keySet().equals(Set.of("principalSha256","targetSha256","formSha256","state","fields"))
        &&"draft".equals(manifest.get("state"))&&digest(manifest.get("principalSha256"))&&digest(manifest.get("targetSha256"))
        &&digest(manifest.get("formSha256"))&&FormWorkspaceService.hash(manifest).equals(b.get("manifestSha256"))
        &&manifest.get("fields") instanceof List<?> fields&&!fields.isEmpty()&&fields.size()<=200);
    var keys=new HashSet<Object>();
    for(var item:(List<?>)manifest.get("fields")) {
      require(item instanceof Map<?,?>);var field=(Map<?,?>)item;boolean file="FILE_REFERENCE".equals(field.get("kind"));
      require((file||"TEXT".equals(field.get("kind")))&&field.keySet().equals(file?Set.of("key","kind","sha256","size"):Set.of("key","kind","sha256"))
          &&field.get("key") instanceof String key&&key.matches("mrs-[a-f0-9]{24}")&&keys.add(key)&&digest(field.get("sha256"))
          &&(!file||field.get("size") instanceof Number size&&size.longValue()>=0&&size.doubleValue()==size.longValue()));
    }
    require("mrs-step.v1".equals(protocol.get("adapter"))&&"draft_save".equals(protocol.get("stage"))&&
        Objects.equals(protocol.get("pageUrlSha256"),b.get("pageUrlSha256"))&&Objects.equals(protocol.get("afterFormSha256"),manifest.get("formSha256"))&&
        Objects.equals(protocol.get("principalSha256"),manifest.get("principalSha256"))&&
        Objects.equals(grant.get("bodySha256"),actual.get("bodySha256"))&&Objects.equals(grant.get("urlSha256"),actual.get("urlSha256"))&&
        "PUT".equals(actual.get("method"))&&Boolean.TRUE.equals(actual.get("responseReceived"))&&actual.get("httpStatus") instanceof Number status&&
        status.intValue()>=200&&status.intValue()<300);
  }
  private static boolean digest(Object value){return value instanceof String text&&text.matches("[a-f0-9]{64}");}
}
