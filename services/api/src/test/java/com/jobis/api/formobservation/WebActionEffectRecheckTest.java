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
  private static final String ORIGIN="https://wins21.recruiter.co.kr";
  private static final String UPLOAD="https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/upload/resume?systemResumeItemSn=";
  private WebActionResumeInput.EffectRecheck transferredProof(Fixture f){
    return new WebActionResumeInput.EffectRecheck(f.receipt,"d".repeat(64),"b".repeat(64),"e".repeat(64),"c".repeat(64),"same_live_transferred_file_bytes",false);
  }
  private Map<String,Object> uploadGrant(String item){
    return new LinkedHashMap<>(Map.of("method","POST","effect","file_upload","urlSha256",FormObservationValidator.hash(UPLOAD+item),
        "bodySha256","f".repeat(64),"proofSha256","a".repeat(64),"sizeBytes",500,"materialHashes",List.of("b".repeat(64)),
        "protocol",new LinkedHashMap<>(Map.of("adapter","mrs-step.v1","stage","upload_file","fieldBindingSha256","c".repeat(64),
          "pageUrlSha256",FormObservationValidator.hash(ORIGIN+"/v1/applicant/resume-form/12?step=2")))));
  }
  private void grants(Fixture f,List<?> requests){
    f.lease.put("request_grants_json",FormObservationValidator.canonical(Map.of("requests",requests,
        "pageUrlSha256",FormObservationValidator.hash(ORIGIN+"/v1/applicant/resume-form/12?step=2"))));
  }
  private Fixture transferredFixture(){var f=fixture();grants(f,List.of(uploadGrant("143")));return f;}
  private void rejected(Fixture f,WebActionResumeInput.EffectRecheck proof,String reason){
    assertThatThrownBy(()->WebActionEffectRecheck.validate(ORIGIN,f.lease,proof)).as(reason)
        .isInstanceOf(FormWorkspaceService.Failure.class).hasMessage("WEB_ACTION_EFFECT_RECHECK_CHANGED");
  }
  @Test void acceptsOneTransferredDocumentGrantAndPreservesOriginalReceiptAndGrant(){
    for(String item:List.of("143","9001"))for(boolean explicitFalse:List.of(false,true)){
      var f=transferredFixture();grants(f,List.of(uploadGrant(item)));
      if(explicitFalse){f.receipt.put("verified",false);f.receipt.put("uploadCompleteVerified",false);f.hash();}
      String receipt=FormObservationValidator.canonical(f.receipt),lease=FormObservationValidator.canonical(f.lease);
      assertThatCode(()->WebActionEffectRecheck.validate(ORIGIN,f.lease,transferredProof(f))).doesNotThrowAnyException();
      assertThat(FormObservationValidator.canonical(f.receipt)).isEqualTo(receipt);
      assertThat(FormObservationValidator.canonical(f.lease)).isEqualTo(lease);
      rejected(f,f.proof(),"전송 허가가 있으면 미전송 복구로 바꿀 수 없다");
    }
  }
  @Test void transferredFileRequiresExactlyOneCentralGrant(){
    for(String change:List.of("missing","noRequests","zero","two","notAList","notAGrant")){
      var f=transferredFixture();
      switch(change){
        case "missing" -> f.lease.remove("request_grants_json");
        case "noRequests" -> f.lease.put("request_grants_json","{}");
        case "zero" -> grants(f,List.of());
        case "two" -> grants(f,List.of(uploadGrant("143"),uploadGrant("9001")));
        case "notAList" -> f.lease.put("request_grants_json","{\"requests\":{}}");
        case "notAGrant" -> grants(f,List.of("invalid"));
      }
      rejected(f,transferredProof(f),change);
    }
  }
  @Test void transferredFileRejectsPhotoForeignOrSaveEndpointAndChangedGrantMaterial(){
    for(String change:List.of("photo","otherItem","foreign","query","draftUrl","finalUrl","method","draftEffect","finalEffect","material","extraMaterial","recovery")){
      var f=transferredFixture();var g=uploadGrant("143");
      switch(change){
        case "photo" -> g.put("urlSha256",FormObservationValidator.hash(UPLOAD+"117"));
        case "otherItem" -> g.put("urlSha256",FormObservationValidator.hash(UPLOAD+"110802"));
        case "foreign" -> g.put("urlSha256",FormObservationValidator.hash(UPLOAD.replace("api-mrs-apl.recruiter.co.kr","foreign.example")+"143"));
        case "query" -> g.put("urlSha256",FormObservationValidator.hash(UPLOAD+"143&submit=true"));
        case "draftUrl" -> g.put("urlSha256",FormObservationValidator.hash("https://api-mrs-apl.recruiter.co.kr/applicant/v1/resume/step2"));
        case "finalUrl" -> g.put("urlSha256",FormObservationValidator.hash("https://api-mrs-apl.recruiter.co.kr/applicant/v1/resume/submit"));
        case "method" -> g.put("method","PUT");
        case "draftEffect" -> g.put("effect","draft_save");
        case "finalEffect" -> g.put("effect","final_submit");
        case "material" -> g.put("materialHashes",List.of("a".repeat(64)));
        case "extraMaterial" -> g.put("materialHashes",List.of("b".repeat(64),"a".repeat(64)));
        case "recovery" -> g.put("recovery",Map.of());
      }
      grants(f,List.of(g));rejected(f,transferredProof(f),change);
    }
  }
  @Test void transferredFileRejectsDifferentPageBindingAndProtocol(){
    for(String change:List.of("adapter","stage","fieldBindingSha256","pageUrlSha256","missingPage","missingProtocol","principalSha256","beforeFormSha256","afterFormSha256")){
      var f=transferredFixture();var g=uploadGrant("143");var p=(Map<String,Object>)g.get("protocol");
      if(change.equals("missingProtocol"))g.remove("protocol");
      else if(change.equals("missingPage"))p.remove("pageUrlSha256");
      else p.put(change,"a".repeat(64));
      grants(f,List.of(g));rejected(f,transferredProof(f),change);
    }
    var f=transferredFixture();f.lease.put("request_grants_json",FormObservationValidator.canonical(Map.of("requests",List.of(uploadGrant("143")))));
    rejected(f,transferredProof(f),"중앙 관찰 페이지 누락");
  }
  @Test void transferredFileRejectsChangedLeaseIdentityAndOriginalReceipt(){
    for(String key:List.of("state","action_name","plan_hash","material_ref","operation_id","element_ref","material_hash","material_set_json","result_hash")){
      var f=transferredFixture();f.lease.put(key,key.equals("plan_hash")?null:"changed");rejected(f,transferredProof(f),key);
    }
    var f=transferredFixture();f.receipt.put("elementRef","changed");rejected(f,transferredProof(f),"원본 영수증 해시 변경");
    assertThatThrownBy(()->WebActionEffectRecheck.validate("https://other.example",f.lease,transferredProof(f))).isInstanceOf(FormWorkspaceService.Failure.class);
  }
  @Test void transferredFileRejectsAcknowledgedEffectsAndSaveMarkersEvenWithMatchingReceiptHash(){
    for(String key:List.of("operationId","action","materialRef","elementRef","sourceSha256","status","errorCode","writeAttempted","submissionAuthorized","verified","uploadCompleteVerified",
        "network","networkFailure","protocolUpload","fileMaterials","saveRequested","stepSaveRequested")){
      var f=transferredFixture();
      Object value=switch(key){case "writeAttempted" -> false;case "submissionAuthorized","verified","uploadCompleteVerified","saveRequested","stepSaveRequested" -> true;
        case "network","networkFailure","protocolUpload","fileMaterials" -> Map.of();default -> "changed";};
      f.receipt.put(key,value);f.hash();rejected(f,transferredProof(f),key);
    }
    for(String key:List.of("saveRequested","stepSaveRequested","verified","uploadCompleteVerified")){
      var f=transferredFixture();f.receipt.put(key,null);f.hash();rejected(f,transferredProof(f),key+" null");
    }
  }
  @Test void transferredFileRequiresReadOnlyBytesReferenceAndCurrentFieldBinding(){
    var f=transferredFixture();var p=transferredProof(f);
    for(var bad:List.of(
        new WebActionResumeInput.EffectRecheck(p.receipt(),p.stateSha256(),p.sourceSha256(),null,p.fieldBindingSha256(),p.verification(),false),
        new WebActionResumeInput.EffectRecheck(p.receipt(),p.stateSha256(),p.sourceSha256(),p.fileReferenceSha256(),null,p.verification(),false),
        new WebActionResumeInput.EffectRecheck(p.receipt(),p.stateSha256(),p.sourceSha256(),p.fileReferenceSha256(),"a".repeat(64),p.verification(),false),
        new WebActionResumeInput.EffectRecheck(p.receipt(),p.stateSha256(),"a".repeat(64),p.fileReferenceSha256(),p.fieldBindingSha256(),p.verification(),false),
        new WebActionResumeInput.EffectRecheck(p.receipt(),FormWorkspaceService.hash(List.of()),p.sourceSha256(),p.fileReferenceSha256(),p.fieldBindingSha256(),p.verification(),false),
        new WebActionResumeInput.EffectRecheck(p.receipt(),p.stateSha256(),p.sourceSha256(),p.fileReferenceSha256(),p.fieldBindingSha256(),p.verification(),true)))
      rejected(f,bad,"읽기 전용 현재 파일 증명");
  }
}
