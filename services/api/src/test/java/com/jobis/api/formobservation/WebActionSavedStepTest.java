package com.jobis.api.formobservation;

import org.junit.jupiter.api.Test;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

class WebActionSavedStepTest {
  record Fixture(Map<String,Object> lease,Map<String,Object> receipt,Map<String,Object> readback) {
    WebActionResumeInput.SavedStep proof(){return new WebActionResumeInput.SavedStep(receipt,readback);}
  }
  Fixture fixture(){
    var request=new LinkedHashMap<String,Object>(Map.of("method","PUT","bodySha256","b".repeat(64),"urlSha256","c".repeat(64),"responseReceived",true,"httpStatus",200));
    var receipt=new LinkedHashMap<String,Object>(Map.of("operationId","a".repeat(64),"status","action_dispatched","saveRequested",false,
        "stepSaveRequested",true,"submissionAuthorized",false,"network",Map.of("writeRequests",1,"requestHashes",List.of(request))));
    var protocol=Map.of("adapter","mrs-step.v1","stage","draft_save","pageUrlSha256","d".repeat(64),"afterFormSha256","e".repeat(64));
    var grant=new LinkedHashMap<String,Object>(request);grant.put("effect","draft_save");grant.put("protocol",protocol);
    var lease=new LinkedHashMap<String,Object>(Map.of("state","verified","action_name","click","operation_id","a".repeat(64),"result_hash",FormWorkspaceService.hash(receipt),
        "request_grants_json",FormObservationValidator.canonical(Map.of("requests",List.of(grant)))));
    var readback=new LinkedHashMap<String,Object>(Map.of("schemaVersion","mrs-step-readback.v1","status","verified","freshContext",true,"writeRequests",0,
        "verificationLevel","stored_values_and_file_references","wholeFormComplete",false,"pageUrlSha256","d".repeat(64),"manifestSha256","e".repeat(64)));
    return new Fixture(lease,receipt,readback);
  }
  @Test void acceptsStoredStepOnlyWithOriginalAckAndFreshMatchingManifest(){
    var f=fixture();var before=FormWorkspaceService.hash(f.lease());
    assertThatCode(()->WebActionSavedStep.validate("https://wins21.recruiter.co.kr",f.lease(),f.proof())).doesNotThrowAnyException();
    assertThat(FormWorkspaceService.hash(f.lease())).isEqualTo(before);
  }
  @Test void rejectsFinalSaveMissingResponseChangedManifestAndOtherOrigin(){
    for(String change:List.of("save","response","manifest","fresh","writes","origin","absent")){
      var f=fixture();
      if(change.equals("save")){f.receipt().put("saveRequested",true);f.lease().put("result_hash",FormWorkspaceService.hash(f.receipt()));}
      if(change.equals("response")){((Map<String,Object>)((List<?>)((Map<?,?>)f.receipt().get("network")).get("requestHashes")).getFirst()).put("httpStatus",401);f.lease().put("result_hash",FormWorkspaceService.hash(f.receipt()));}
      if(change.equals("manifest"))f.readback().put("manifestSha256","0".repeat(64));
      if(change.equals("fresh"))f.readback().put("freshContext",false);
      if(change.equals("writes"))f.readback().put("writeRequests",1);
      assertThatThrownBy(()->WebActionSavedStep.validate(change.equals("origin")?"https://other.example":"https://wins21.recruiter.co.kr",f.lease(),change.equals("absent")?null:f.proof())).isInstanceOf(FormWorkspaceService.Failure.class);
    }
  }
}
