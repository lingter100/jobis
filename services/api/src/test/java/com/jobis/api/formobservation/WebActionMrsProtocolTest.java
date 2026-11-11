package com.jobis.api.formobservation;

import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class WebActionMrsProtocolTest {
  private static final String ORIGIN="https://wins21.recruiter.co.kr", API="https://api-mrs-apl.recruiter.co.kr", H="a".repeat(64);
  private WebActionProgramInput.RequestProof proof(String page,String stage,String adapter){
    boolean draft=stage.equals("draft_save");
    return new WebActionProgramInput.RequestProof("generic-request.v1",draft?"draft_save":"file_upload","e1",draft?null:H,List.of(H),true,false,draft,H,
        new WebActionProgramInput.ProtocolProof(adapter,stage,page,H,null,null,null,draft?H:null,draft?H:null,draft?H:null,null,null));
  }
  private WebActionProgramInput.NetworkRequest request(String url,String method,String mime){return new WebActionProgramInput.NetworkRequest(method,url,H,123,mime);}
  private void scope(String page,String stage,String url,String method,String mime){WebActionMrsProtocol.scope(ORIGIN,ORIGIN+"/career/jobs/9",request(url,method,mime),proof(page,stage,"mrs-step.v1"));}
  @Test void permitsOnlyCurrentStepUploadAndDraft(){
    for(int step=1;step<=4;step++)scope(ORIGIN+"/v1/applicant/resume-form/12?step="+step,"draft_save",API+"/applicant/v1/resume/step"+step,"PUT","application/json");
    scope(ORIGIN+"/v1/applicant/resume-form/12?step=1","upload_file",API+"/applicant/v1/attach-file/upload/resume?systemResumeItemSn=117","POST","multipart/form-data");
    for(int item:List.of(143,9001,110802))scope(ORIGIN+"/v1/applicant/resume-form/12?step=2","upload_file",API+"/applicant/v1/attach-file/upload/resume?systemResumeItemSn="+item,"POST","multipart/form-data");
  }
  @Test void rejectsDifferentNoticeStepOriginAndFinalSubmission(){
    var page=ORIGIN+"/v1/applicant/resume-form/12?step=1";
    assertThrows(FormWorkspaceService.Failure.class,()->WebActionMrsProtocol.scope(ORIGIN,ORIGIN+"/v1/applicant/resume-form/13?step=1",request(API+"/applicant/v1/resume/step1","PUT","application/json"),proof(page,"draft_save","mrs-step.v1")));
    for(String bad:List.of(API+"/applicant/v1/resume/step2",API+"/applicant/v1/resume/submit",API+"/applicant/v1/resume/step1?submit=true","https://other.example/api"))
      assertThrows(FormWorkspaceService.Failure.class,()->scope(page,"draft_save",bad,"PUT","application/json"));
    for(String bad:List.of(page+"&step=2",page+"#anchor",page.replace("step=1","step=5"),page.replace("wins21.","other.")))
      assertThrows(FormWorkspaceService.Failure.class,()->scope(bad,"draft_save",API+"/applicant/v1/resume/step1","PUT","application/json"));
    assertThrows(FormWorkspaceService.Failure.class,()->scope(page,"upload_file",API+"/applicant/v1/attach-file/upload/resume?systemResumeItemSn=143","POST","multipart/form-data"));
  }
  @Test void portfolioUploadCannotChangeTheStepItemMethodOrQuery(){
    String endpoint=API+"/applicant/v1/attach-file/upload/resume?systemResumeItemSn=110802";
    for(int step:List.of(1,3,4))assertThrows(FormWorkspaceService.Failure.class,()->scope(ORIGIN+"/v1/applicant/resume-form/12?step="+step,"upload_file",endpoint,"POST","multipart/form-data"));
    String page=ORIGIN+"/v1/applicant/resume-form/12?step=2";
    for(String url:List.of(endpoint+"&submit=true",endpoint.replace("110802","110803")))assertThrows(FormWorkspaceService.Failure.class,()->scope(page,"upload_file",url,"POST","multipart/form-data"));
    assertThrows(FormWorkspaceService.Failure.class,()->scope(page,"upload_file",endpoint,"PUT","multipart/form-data"));
  }
  @Test void doesNotMixOtherAdapterProtocolOrMime(){
    String page=ORIGIN+"/v1/applicant/resume-form/12?step=1", url=API+"/applicant/v1/resume/step1";
    assertThrows(FormWorkspaceService.Failure.class,()->WebActionMrsProtocol.scope(ORIGIN,ORIGIN+"/career/jobs/9",request(url,"PUT","application/json"),proof(page,"draft_save","fairy-step.v1")));
    assertThrows(FormWorkspaceService.Failure.class,()->scope(page,"draft_save",url,"POST","application/json"));
    assertThrows(FormWorkspaceService.Failure.class,()->scope(page,"draft_save",url,"PUT","text/plain"));
  }
  @Test void nextIsDraftOnlyBeforeTheFinalStepAndOnlyForMrs(){
    for(int step=1;step<=3;step++)assertTrue(WebActionMrsProtocol.nextDraftIntent(proof(ORIGIN+"/v1/applicant/resume-form/12?step="+step,"draft_save","mrs-step.v1"),"다음"));
    assertFalse(WebActionMrsProtocol.nextDraftIntent(proof(ORIGIN+"/v1/applicant/resume-form/12?step=4","draft_save","mrs-step.v1"),"다음"));
    var p=proof(ORIGIN+"/v1/applicant/resume-form/12?step=1","draft_save","mrs-step.v1");
    for(String name:List.of("최종 제출","다음 및 제출","지원 완료","Next"))assertFalse(WebActionMrsProtocol.nextDraftIntent(p,name));
    assertFalse(WebActionMrsProtocol.nextDraftIntent(proof(ORIGIN+"/v1/applicant/resume-form/12?step=1","upload_file","mrs-step.v1"),"다음"));
    assertFalse(WebActionMrsProtocol.nextDraftIntent(proof(ORIGIN+"/v1/applicant/resume-form/12?step=1","draft_save","fairy-step.v1"),"다음"));
  }
}
