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
    require("mrs-step.v1".equals(protocol.get("adapter"))&&"draft_save".equals(protocol.get("stage"))&&
        Objects.equals(protocol.get("pageUrlSha256"),b.get("pageUrlSha256"))&&Objects.equals(protocol.get("afterFormSha256"),b.get("manifestSha256"))&&
        Objects.equals(grant.get("bodySha256"),actual.get("bodySha256"))&&Objects.equals(grant.get("urlSha256"),actual.get("urlSha256"))&&
        "PUT".equals(actual.get("method"))&&Boolean.TRUE.equals(actual.get("responseReceived"))&&actual.get("httpStatus") instanceof Number status&&
        status.intValue()>=200&&status.intValue()<300);
  }
}
