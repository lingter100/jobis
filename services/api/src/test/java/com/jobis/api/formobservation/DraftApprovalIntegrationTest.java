package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:draft-approval;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none","spring.sql.init.mode=always","FORM_WORKSPACE_ENABLED=true",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-material-test-schema.sql,classpath:cover-letter-test-schema.sql,classpath:application-profile-test-schema.sql,classpath:input-approval-test-schema.sql,classpath:input-job-test-schema.sql,classpath:draft-approval-test-schema.sql"})
class DraftApprovalIntegrationTest extends InputJobIntegrationTest {
  private final String mrsKey="mrs-"+"a".repeat(24);
  Map<String,Object> mrsSelection;
  String mrsMaterial;
  Map<String,Object> mrsInput(String step) throws Exception {
    return mrsInput(step,step.equals("2"));
  }
  Map<String,Object> mrsInput(String step,boolean withFile) throws Exception {
    String url="https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step="+step;
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",url,"title","합성 공고","positionName","시험"));
    jdbc.update("UPDATE cover_letter SET items_json=? WHERE id=?",json.writeValueAsString(List.of(Map.of("id",answer,"question","질문","answer","고정 원문","maxLength",0))),document);
    mrsSelection=new HashMap<>(input());mrsSelection.put("files",List.of());mrsSelection.put("answers",List.of());mrsSelection.put("profile",List.of());
    Map<String,Object> field=textField();String observed="question_1";
    if(withFile){mrsSelection.put("files",input().get("files"));mrsMaterial="file:"+material;field=fileField();observed="proof_1";}
    else if(!step.equals("4")){
      String row=UUID.randomUUID().toString();
      jdbc.update("INSERT INTO application_profile(member_id,revision,rows_json,updated_at) VALUES(1,1,?,CURRENT_TIMESTAMP)",json.writeValueAsString(List.of(Map.of("id",row,"kind","TRAINING","title","교육 1","values",Map.of("name","고정 원문")))));
      mrsSelection.put("profile",List.of(Map.of("rowId",row,"fieldKey","name","revision",1)));mrsMaterial="profile:"+row+":name";
    }else{mrsSelection.put("answers",input().get("answers"));mrsMaterial="answer:"+document+":"+answer;}
    var job=claimed();var oi=observationInput();oi.put("pageUrl",url);oi.put("fields",List.of(field));
    var obs=body(agent(device,"observations",oi).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk());job.put("observationId",obs.get("id"));
    var grant=grantInput(obs);grant.put("selection",mrsSelection);grant.put("previewHash",body(preview(mrsSelection,1)).get("previewHash"));grant.put("bindings",List.of(Map.of("fieldRef",observed,"materialRef",mrsMaterial)));
    approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());agent(device,"jobs/"+job.get("id")+"/result",receiptInput(job,grant)).andExpect(status().isOk());
    Map<String,Object> savedField=withFile?Map.of("key",mrsKey,"kind","FILE_REFERENCE","sha256","c".repeat(64),"size",0):Map.of("key",mrsKey,"kind","TEXT","sha256",FormObservationValidator.hash(""));
    Map<String,Object> question=withFile?Map.of("key",mrsKey,"label","성적증명서","kind","FILE_REFERENCE","purpose","TRANSCRIPT","sourceSha256","a".repeat(64),"referenceSha256","d".repeat(64),"size",3):Map.of("key",mrsKey,"label","교육 또는 문항","maxLength",100);
    return new HashMap<>(Map.of("id",UUID.randomUUID().toString(),"expectedOwnerId","1","inputJobId",job.get("id"),"adapterId","mrs-step.v1","sectorId",step,
      "before",Map.of("principalSha256","a".repeat(64),"targetSha256",FormWorkspaceService.hash(List.of("mrs-step.v1","12",step)),"formSha256","b".repeat(64),"state","draft","fields",List.of(savedField)),"questions",List.of(question)));
  }
  Map<String,Object> mrsGrant(Map<String,Object> prep) throws Exception {
    return new HashMap<>(Map.of("expectedOwnerId","1","preparationHash",prep.get("preparationHash"),"previewHash",body(preview(mrsSelection,1)).get("previewHash"),"selection",mrsSelection,"bindings",List.of(Map.of("key",mrsKey,"materialRef",mrsMaterial)),"allowSave",true));
  }
  @Test void mrsEducationUsesCurrentProfileAndCannotSaveAfterProfileChanges() throws Exception {
    var prepared=body(agent(device,"drafts",mrsInput("3")).andExpect(status().isOk()).andExpect(jsonPath("$.scope").value("mrs_approved_step")));
    var approved=body(saveGrant((String)prepared.get("id"),mrsGrant(prepared),1).andExpect(status().isOk()));var consumed=consumeDraft(approved);
    jdbc.update("UPDATE application_profile SET revision=2 WHERE member_id=1");
    agent(device,"drafts/"+approved.get("id")+"/check",Map.of("consumeToken",consumed.get("consumeToken"))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
  }
  @Test void mrsStepTwoProfileUsesExactCentralHash() throws Exception {
    var prepared=body(agent(device,"drafts",mrsInput("2",false)).andExpect(status().isOk()));
    var approved=body(saveGrant((String)prepared.get("id"),mrsGrant(prepared),1).andExpect(status().isOk()));
    assertThat(json.writeValueAsString(approved)).contains(FormObservationValidator.hash("고정 원문"));
    consumeDraft(approved);
  }
  @Test void mrsTranscriptReferenceHasSeparateVerificationLevel() throws Exception {
    var prepared=body(agent(device,"drafts",mrsInput("2")).andExpect(status().isOk()));
    var approved=body(saveGrant((String)prepared.get("id"),mrsGrant(prepared),1).andExpect(status().isOk()));var consumed=consumeDraft(approved);var result=successReceipt(approved,consumed);
    agent(device,"drafts/"+approved.get("id")+"/result",result).andExpect(status().isUnprocessableContent());result.put("status","saved_reference_verified");
    agent(device,"drafts/"+approved.get("id")+"/result",result).andExpect(status().isOk());
  }
  @Test void mrsMissingFilePurposeIsRejectedWithoutServerError() throws Exception {
    var input=mrsInput("2");var question=new HashMap<>((Map<String,Object>)((List<?>)input.get("questions")).getFirst());
    question.remove("purpose");input.put("questions",List.of(question));
    agent(device,"drafts",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DRAFT_FILE_PROOF_INVALID"));
  }
  @Test void mrsQuestionAndStageCannotBeRelabeledAsLegacyProviderOrOtherStage() throws Exception {
    var input=mrsInput("4");input.put("sectorId","3");agent(device,"drafts",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DRAFT_SITE_TARGET_MISMATCH"));
    input.put("sectorId","4");input.put("adapterId","autoever-application.v1");agent(device,"drafts",input).andExpect(status().isUnprocessableContent());
    input.put("adapterId","mrs-step.v1");var prep=body(agent(device,"drafts",input).andExpect(status().isOk()));
    var approved=body(saveGrant((String)prep.get("id"),mrsGrant(prep),1).andExpect(status().isOk()));consumeDraft(approved);agent(device,"drafts/"+approved.get("id")+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isConflict());
  }
  Map<String,Object> autoeverInput() throws Exception {
    String url="https://career.hyundai-autoever.com/ko/o/123/apply";
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",url,"title","공고","positionName","직무"));
    jdbc.update("UPDATE career_material SET category='RESUME' WHERE id=?",material);
    jdbc.update("UPDATE cover_letter SET items_json=? WHERE id=?",json.writeValueAsString(List.of(Map.of("id",answer,"question","질문","answer","고정 원문","maxLength",0))),document);
    var job=claimed();var observedInput=observationInput();observedInput.put("pageUrl",url);
    var resume=new HashMap<>(fileField());resume.put("filePurpose","RESUME");resume.put("label","이력서");observedInput.put("fields",List.of(textField(),resume));
    var obs=body(agent(device,"observations",observedInput).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk());job.put("observationId",obs.get("id"));
    var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());
    var receipt=receiptInput(job,grant);
    // 입력 시험의 답변 원본도 이번 고정 목업에 맞춘다.
    var receipts=(List<Map<String,Object>>)receipt.get("receipts");
    receipt.put("receipts",receipts.stream().map(r->{var copy=new HashMap<>(r);if(copy.get("fieldRef").equals("question_1"))copy.put("sha256",FormObservationValidator.hash("고정 원문"));return copy;}).toList());
    agent(device,"jobs/"+job.get("id")+"/result",receipt).andExpect(status().isOk());
    return new HashMap<>(Map.of("id",UUID.randomUUID().toString(),"expectedOwnerId","1","inputJobId",job.get("id"),"adapterId","autoever-application.v1","sectorId","123",
      "before",Map.of("principalSha256","a".repeat(64),"targetSha256",FormWorkspaceService.hash(List.of("autoever-application.v1","123","123")),"formSha256","b".repeat(64),"state","draft",
        "fields",List.of(Map.of("key","question-12345678","kind","TEXT","sha256",FormObservationValidator.hash("")),Map.of("key","file-resume","kind","FILE_REFERENCE","sha256","c".repeat(64),"size",0))),
      "questions",List.of(Map.of("key","question-12345678","label","질문","maxLength",100),
        Map.of("key","file-resume","label","이력서","kind","FILE_REFERENCE","purpose","RESUME","sourceSha256","a".repeat(64),"referenceSha256","d".repeat(64),"size",3))));
  }
  Map<String,Object> autoeverGrant(Map<String,Object> preparation) throws Exception {
    var selection=input();var preview=body(preview(selection,1).andExpect(status().isOk()));
    return new HashMap<>(Map.of("expectedOwnerId","1","preparationHash",preparation.get("preparationHash"),"previewHash",preview.get("previewHash"),"selection",selection,
      "bindings",List.of(Map.of("key","question-12345678","materialRef","answer:"+document+":"+answer),Map.of("key","file-resume","materialRef","file:"+material)),"allowSave",true));
  }
  @Test void autoeverSavedReferencesAreNotReportedAsDownloadedFileBytes() throws Exception {
    var prep=body(agent(device,"drafts",autoeverInput()).andExpect(status().isOk()));
    var approved=body(saveGrant((String)prep.get("id"),autoeverGrant(prep),1).andExpect(status().isOk()));
    assertThat((String)approved.get("fileVerification")).isEqualTo("server_reference");
    var consumed=consumeDraft(approved);var result=successReceipt(approved,consumed);result.put("fieldsVerified",2);
    agent(device,"drafts/"+approved.get("id")+"/result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DRAFT_VERIFICATION_LEVEL_MISMATCH"));
    result.put("status","saved_reference_verified");
    agent(device,"drafts/"+approved.get("id")+"/result",result).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("saved_reference_verified")).andExpect(jsonPath("$.savedInSite").value(true));
  }
  @Test void autoeverFileReferenceRequiresApprovedOriginalAndPurpose() throws Exception {
    var input=autoeverInput();var questions=(List<Map<String,Object>>)input.get("questions");
    var fileQuestion=new HashMap<>(questions.get(1));fileQuestion.put("sourceSha256","f".repeat(64));input.put("questions",List.of(questions.get(0),fileQuestion));
    var prep=body(agent(device,"drafts",input).andExpect(status().isOk()));
    saveGrant((String)prep.get("id"),autoeverGrant(prep),1).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DRAFT_FILE_SOURCE_CHANGED"));
    jdbc.update("DELETE FROM automation_draft_preparation");fileQuestion.put("purpose","COVER_LETTER");
    agent(device,"drafts",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DRAFT_FILE_PROOF_INVALID"));
  }
  @Test void canonicalDigestMatchesPcForKoreanNewlineEmojiAndKeyOrder() {
    assertThat(FormWorkspaceService.hash(Map.of("b",1,"a",Arrays.asList("한글\n😀",null,true))))
        .isEqualTo("9625070e9dd43a0608f4132f2c26199190fe9c46aadcfffefb01af5ab901437b");
  }
  @Test void draftQueueOnlyExposesOwnDeviceCompletedSourcesAndUnfinishedGrants() throws Exception {
    var input=preparationInput();String endpoint=path(device,"drafts");
    mvc.perform(get(endpoint).header("Authorization","Bearer "+device.get("credential"))).andExpect(status().isOk()).andExpect(jsonPath("$.candidates.length()").value(1)).andExpect(jsonPath("$.drafts.length()").value(0));
    var other=pc.begin("다른 PC","draft-queue");pc.approve(1,(String)other.get("connectionCode"));
    mvc.perform(get(path(other,"drafts")).header("Authorization","Bearer "+other.get("credential"))).andExpect(status().isOk()).andExpect(jsonPath("$.candidates.length()").value(0));
    agent(device,"drafts",input).andExpect(status().isOk());
    mvc.perform(get(endpoint).header("Authorization","Bearer "+device.get("credential"))).andExpect(status().isOk()).andExpect(jsonPath("$.candidates.length()").value(0)).andExpect(jsonPath("$.drafts[0].state").value("awaiting_approval"));
    jdbc.update("UPDATE automation_draft_preparation SET expires_at=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)));
    mvc.perform(get(endpoint).header("Authorization","Bearer "+device.get("credential"))).andExpect(status().isOk()).andExpect(jsonPath("$.drafts.length()").value(0));
  }
  @Test void concurrentDraftConsumptionReturnsOriginalOnlyOnce() throws Exception {
    var approved=approvedDraft();var start=new java.util.concurrent.CountDownLatch(1);
    try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)) {
      java.util.concurrent.Callable<Integer> call=()->{start.await();return agent(device,"drafts/"+approved.get("id")+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andReturn().getResponse().getStatus();};
      var first=pool.submit(call);var second=pool.submit(call);start.countDown();
      assertThat(List.of(first.get(10,java.util.concurrent.TimeUnit.SECONDS),second.get(10,java.util.concurrent.TimeUnit.SECONDS))).containsExactlyInAnyOrder(200,409);
    }
  }
  Map<String,Object> preparationInput() throws Exception {
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl","https://careers.lg.com/apply/detail?id=123","title","공고","positionName","직무"));
    jdbc.update("UPDATE cover_letter SET items_json=? WHERE id=?",json.writeValueAsString(List.of(Map.of("id",answer,"question","질문","answer","  한글\n원문 😀  ","maxLength",0))),document);
    var job=claimed();var observedInput=observationInput();observedInput.put("pageUrl","https://careers.lg.com/apply/detail?id=123");
    var obs=body(agent(device,"observations",observedInput).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk());job.put("observationId",obs.get("id"));
    var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());
    agent(device,"jobs/"+job.get("id")+"/result",receiptInput(job,grant)).andExpect(status().isOk());
    var before=Map.of("principalSha256","a".repeat(64),"targetSha256",FormWorkspaceService.hash(List.of("lg-introduces.v1","123","7")),"formSha256","b".repeat(64),"state","draft",
        "fields",List.of(Map.of("key","question-1","kind","TEXT","sha256",FormObservationValidator.hash(""))));
    return new HashMap<>(Map.of("id",UUID.randomUUID().toString(),"expectedOwnerId","1","inputJobId",job.get("id"),"adapterId","lg-introduces.v1","sectorId","7","before",before,
        "questions",List.of(Map.of("key","question-1","label","질문","minLength",1,"maxLength",100))));
  }
  Map<String,Object> prepared() throws Exception {return body(agent(device,"drafts",preparationInput()).andExpect(status().isOk()));}
  Map<String,Object> draftGrant(Map<String,Object> preparation) throws Exception {
    var selection=new HashMap<>(input());selection.put("files",List.of());
    var preview=body(preview(selection,1).andExpect(status().isOk()));
    return new HashMap<>(Map.of("expectedOwnerId","1","preparationHash",preparation.get("preparationHash"),"previewHash",preview.get("previewHash"),"selection",selection,
        "bindings",List.of(Map.of("key","question-1","materialRef","answer:"+document+":"+answer)),"allowSave",true));
  }
  ResultActions saveGrant(String id,Map<String,Object> input,long owner) throws Exception {
    return mvc.perform(post("/api/v1/automation-drafts/"+id+"/approve").with(owner(owner)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input)));
  }
  Map<String,Object> approvedDraft() throws Exception {
    var prepared=prepared();return body(saveGrant((String)prepared.get("id"),draftGrant(prepared),1).andExpect(status().isOk()));
  }
  Map<String,Object> consumeDraft(Map<String,Object> approved) throws Exception {
    return body(agent(device,"drafts/"+approved.get("id")+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isOk()));
  }
  Map<String,Object> successReceipt(Map<String,Object> approved,Map<String,Object> consumed) {
    var result=new HashMap<String,Object>();result.put("consumeToken",consumed.get("consumeToken"));result.put("status","saved_verified");result.put("reason",null);
    result.put("writeAttempted",true);result.put("fieldsVerified",1);result.put("approvalSha256",approved.get("approvalHash"));
    result.put("manifestSha256",FormWorkspaceService.hash(((Map<?,?>)approved.get("approval")).get("after")));result.put("submissionAuthorized",false);return result;
  }
  @Test void draftRequiresOwnerDeviceCsrfAndSeparateSavePermission() throws Exception {
    var prepared=prepared();String id=(String)prepared.get("id");var grant=draftGrant(prepared);
    agent(device,"drafts/"+id+"/consume",Map.of("approvalHash","a".repeat(64))).andExpect(status().isConflict());
    mvc.perform(post("/api/v1/automation-drafts/"+id+"/approve").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(grant))).andExpect(status().isForbidden());
    saveGrant(id,grant,2).andExpect(status().isConflict());
    grant.put("expectedOwnerId","2");saveGrant(id,grant,2).andExpect(status().isNotFound());
    grant.put("expectedOwnerId","1");grant.put("allowSave",false);saveGrant(id,grant,1).andExpect(status().isBadRequest());
    grant.put("allowSave",true);var approved=body(saveGrant(id,grant,1).andExpect(status().isOk()));
    var other=pc.begin("다른 PC","draft-other");pc.approve(1,(String)other.get("connectionCode"));
    agent(other,"drafts/"+id+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isForbidden());
    mvc.perform(post(path(device,"drafts/"+id+"/consume")).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(Map.of("approvalHash",approved.get("approvalHash"))))).andExpect(status().isUnauthorized());
    mvc.perform(get("/api/v1/automation-drafts").with(owner(2))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
  }
  @Test void draftPreparationIsIdempotentAndBoundToCompletedJobAndExactSite() throws Exception {
    var input=preparationInput();var first=body(agent(device,"drafts",input).andExpect(status().isOk()));
    assertThat(body(agent(device,"drafts",input).andExpect(status().isOk()))).isEqualTo(first);
    input.put("sectorId","8");agent(device,"drafts",input).andExpect(status().isConflict());
    input.put("id",UUID.randomUUID().toString());agent(device,"drafts",input).andExpect(status().isUnprocessableContent());
    input.put("sectorId","7");agent(device,"drafts",input).andExpect(status().isConflict());
    jdbc.update("DELETE FROM automation_draft_preparation");jdbc.update("UPDATE automation_input_job SET state='awaiting_approval' WHERE id=?",input.get("inputJobId"));
    agent(device,"drafts",input).andExpect(status().isUnprocessableContent());
    jdbc.update("UPDATE automation_input_job SET state='input_verified' WHERE id=?",input.get("inputJobId"));
    var before=new HashMap<>((Map<String,Object>)input.get("before"));before.put("fields",List.of(Map.of("key","question-2","kind","TEXT","sha256","a".repeat(64))));input.put("before",before);
    agent(device,"drafts",input).andExpect(status().isUnprocessableContent());
  }
  @Test void draftBindingsRequireExactAvailableOriginalAndCompleteQuestionSet() throws Exception {
    var prepared=prepared();String id=(String)prepared.get("id");var grant=draftGrant(prepared);
    grant.put("preparationHash","f".repeat(64));saveGrant(id,grant,1).andExpect(status().isConflict());
    grant=draftGrant(prepared);grant.put("previewHash","f".repeat(64));saveGrant(id,grant,1).andExpect(status().isConflict());
    grant=draftGrant(prepared);grant.put("bindings",List.of(Map.of("key","question-2","materialRef","answer:"+document+":"+answer)));saveGrant(id,grant,1).andExpect(status().isUnprocessableContent());
    grant=draftGrant(prepared);grant.put("bindings",List.of(Map.of("key","question-1","materialRef","answer:missing")));saveGrant(id,grant,1).andExpect(status().isUnprocessableContent());
    grant=draftGrant(prepared);grant.put("bindings",List.of());saveGrant(id,grant,1).andExpect(status().isBadRequest());
    grant=draftGrant(prepared);jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);saveGrant(id,grant,1).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
  }
  @Test void changedOriginalAfterApprovalStopsConsumeAndChangedTargetStopsCheck() throws Exception {
    var approved=approvedDraft();String id=(String)approved.get("id");
    jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);
    agent(device,"drafts/"+id+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
    jdbc.update("UPDATE cover_letter SET revision=revision-1 WHERE id=?",document);var consumed=consumeDraft(approved);
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl","https://careers.lg.com/apply/detail?id=124","title","공고","positionName","직무"));
    agent(device,"drafts/"+id+"/check",Map.of("consumeToken",consumed.get("consumeToken"))).andExpect(status().isConflict());
    agent(device,"drafts/"+id+"/result",successReceipt(approved,consumed)).andExpect(status().isConflict());
  }
  @Test void revokedExpiredAndDisconnectedDraftCannotStartOrClaimVerified() throws Exception {
    var approved=approvedDraft();String id=(String)approved.get("id");
    mvc.perform(delete("/api/v1/automation-drafts/"+id+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("revoked"));
    agent(device,"drafts/"+id+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isConflict());
    approved=approvedDraft();id=(String)approved.get("id");var consumed=consumeDraft(approved);
    jdbc.update("UPDATE automation_draft_preparation SET expires_at=? WHERE id=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),id);
    mvc.perform(get("/api/v1/automation-drafts/"+id).with(owner(1))).andExpect(jsonPath("$.state").value("needs_review"));
    agent(device,"drafts/"+id+"/result",successReceipt(approved,consumed)).andExpect(status().isConflict());
    var uncertain=successReceipt(approved,consumed);uncertain.put("status","needs_review");uncertain.put("reason","PC_DRAFT_READBACK_UNAVAILABLE");uncertain.put("fieldsVerified",0);uncertain.put("manifestSha256",null);
    agent(device,"drafts/"+id+"/result",uncertain).andExpect(status().isOk()).andExpect(jsonPath("$.savedInSite").value(false));
    pc.revoke(1,(String)device.get("deviceId"));agent(device,"drafts/"+id+"/check",Map.of("consumeToken",consumed.get("consumeToken"))).andExpect(status().isUnauthorized());
  }
  @Test void mismatchedReceiptAndFinalSubmissionClaimNeverMarkSaved() throws Exception {
    var approved=approvedDraft();var consumed=consumeDraft(approved);String prefix="drafts/"+approved.get("id")+"/";
    agent(device,prefix+"check",Map.of("consumeToken","a".repeat(64))).andExpect(status().isConflict());
    var result=successReceipt(approved,consumed);result.put("submissionAuthorized",true);agent(device,prefix+"result",result).andExpect(status().isBadRequest());
    result=successReceipt(approved,consumed);result.put("manifestSha256","f".repeat(64));agent(device,prefix+"result",result).andExpect(status().isUnprocessableContent());
    result=successReceipt(approved,consumed);result.put("fieldsVerified",0);agent(device,prefix+"result",result).andExpect(status().isUnprocessableContent());
    result=successReceipt(approved,consumed);result.put("approvalSha256","f".repeat(64));agent(device,prefix+"result",result).andExpect(status().isUnprocessableContent());
    assertThat(jdbc.queryForObject("SELECT result_hash FROM automation_draft_preparation WHERE id=?",String.class,approved.get("id"))).isNull();
  }
  @Test void draftRoundTripSeparatesPermissionConsumesOnceAndStoresOnlyHashes() throws Exception {
    var prepared=prepared();String id=(String)prepared.get("id");var input=draftGrant(prepared);
    var approved=body(saveGrant(id,input,1).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("approved")));
    var consumed=body(agent(device,"drafts/"+id+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isOk()));
    assertThat(consumed.get("consumeToken")).isInstanceOf(String.class);
    assertThat(((List<Map<String,Object>>)consumed.get("materials")).getFirst().get("material")).asInstanceOf(org.assertj.core.api.InstanceOfAssertFactories.MAP).containsEntry("text","  한글\n원문 😀  ");
    agent(device,"drafts/"+id+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isConflict());
    var lease=Map.of("consumeToken",consumed.get("consumeToken"));agent(device,"drafts/"+id+"/check",lease).andExpect(status().isOk());
    var grant=(Map<String,Object>)approved.get("approval");
    var result=new HashMap<String,Object>();result.putAll(lease);result.put("status","saved_verified");result.put("reason",null);result.put("writeAttempted",true);result.put("fieldsVerified",1);
    result.put("approvalSha256",approved.get("approvalHash"));result.put("manifestSha256",FormWorkspaceService.hash(grant.get("after")));result.put("submissionAuthorized",false);
    agent(device,"drafts/"+id+"/result",result).andExpect(status().isOk()).andExpect(jsonPath("$.savedInSite").value(true));
    jdbc.update("UPDATE cover_letter SET revision=3 WHERE id=?",document);
    agent(device,"drafts/"+id+"/result",result).andExpect(status().isOk());
    result.put("writeAttempted",false);agent(device,"drafts/"+id+"/result",result).andExpect(status().isConflict());
    var stored=jdbc.queryForMap("SELECT * FROM automation_draft_preparation WHERE id=?",id).toString();
    assertThat(stored).doesNotContain("한글","원문",(String)consumed.get("consumeToken"));
    mvc.perform(get("/api/v1/automation-drafts/"+id).with(owner(2))).andExpect(status().isNotFound());
  }
  @Test void lostReceiptResponseCanBeReplayedAfterApprovalExpiryWithoutNewWritePermission() throws Exception {
    var approved=approvedDraft();var consumed=consumeDraft(approved);String id=(String)approved.get("id");
    var result=successReceipt(approved,consumed);
    var accepted=body(agent(device,"drafts/"+id+"/result",result).andExpect(status().isOk()));
    var original=jdbc.queryForMap("SELECT result_hash,result_json,updated_at FROM automation_draft_preparation WHERE id=?",id);
    jdbc.update("UPDATE automation_draft_preparation SET expires_at=? WHERE id=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),id);
    var replay=body(agent(device,"drafts/"+id+"/result",result).andExpect(status().isOk()));
    assertThat(replay.get("result")).isEqualTo(accepted.get("result"));
    assertThat(replay.get("state")).isEqualTo("saved_verified");
    assertThat(jdbc.queryForMap("SELECT result_hash,result_json,updated_at FROM automation_draft_preparation WHERE id=?",id)).isEqualTo(original);
    agent(device,"drafts/"+id+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isConflict());
    var other=pc.begin("다른 PC","receipt-recovery");pc.approve(1,(String)other.get("connectionCode"));
    agent(other,"drafts/"+id+"/result",result).andExpect(status().isForbidden());
  }
}
