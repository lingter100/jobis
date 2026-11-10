package com.jobis.api.formobservation;

import org.junit.jupiter.api.Test;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

class WebActionEffectRecheckTest {
  record Fixture(Map<String,Object> lease,Map<String,Object> receipt) {
    WebActionResumeInput.EffectRecheck proof(){return new WebActionResumeInput.EffectRecheck(receipt,
        FormWorkspaceService.hash(List.of()),"b".repeat(64),null,"c".repeat(64),"same_live_untransferred_file",false);}
    void hash(){lease.put("result_hash",FormWorkspaceService.hash(receipt));}
  }
  Fixture fixture(){
    var receipt=new LinkedHashMap<String,Object>(Map.of("operationId","a".repeat(64),"action","upload","materialRef","file:synthetic",
        "elementRef","e1","sourceSha256","b".repeat(64),"status","needs_review","errorCode","PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED",
        "writeAttempted",true,"submissionAuthorized",false));
    var lease=new LinkedHashMap<String,Object>(Map.of("state","needs_review","action_name","upload","plan_hash","d".repeat(64),
        "material_ref","file:synthetic","operation_id","a".repeat(64),"element_ref","e1","material_hash","b".repeat(64),
        "request_grants_json",FormObservationValidator.canonical(Map.of("requests",List.of()))));
    var f=new Fixture(lease,receipt);f.hash();return f;
  }
  @Test void acceptsOnlyUntransferredFailureAndPreservesItsOriginalHash(){
    var f=fixture();var before=FormWorkspaceService.hash(f.receipt);
    assertThatCode(()->WebActionEffectRecheck.validate("https://wins21.recruiter.co.kr",f.lease,f.proof())).doesNotThrowAnyException();
    assertThat(FormWorkspaceService.hash(f.receipt)).isEqualTo(before);
  }
  @Test void rejectsIssuedNetworkPermissionSuccessfulUploadAndChangedEvidence(){
    for(String marker:List.of("permission","verified","uploadCompleteVerified","protocolUpload","network","networkFailure","fileMaterials","receipt")){
      var f=fixture();
      if(marker.equals("permission"))f.lease.put("request_grants_json",FormObservationValidator.canonical(Map.of("requests",List.of(Map.of("effect","file_upload")))));
      else if(marker.equals("receipt"))f.receipt.put("elementRef","changed");
      else{f.receipt.put(marker,marker.endsWith("Verified")||marker.equals("verified")?true:Map.of());f.hash();}
      assertThatThrownBy(()->WebActionEffectRecheck.validate("https://wins21.recruiter.co.kr",f.lease,f.proof())).isInstanceOf(FormWorkspaceService.Failure.class);
    }
  }
  @Test void rejectsOtherOriginAndNonemptyState(){
    var f=fixture();assertThatThrownBy(()->WebActionEffectRecheck.validate("https://other.example",f.lease,f.proof())).isInstanceOf(FormWorkspaceService.Failure.class);
    var p=f.proof();var changed=new WebActionResumeInput.EffectRecheck(p.receipt(),"e".repeat(64),p.sourceSha256(),null,p.fieldBindingSha256(),p.verification(),false);
    assertThatThrownBy(()->WebActionEffectRecheck.validate("https://wins21.recruiter.co.kr",f.lease,changed)).isInstanceOf(FormWorkspaceService.Failure.class);
  }
}
