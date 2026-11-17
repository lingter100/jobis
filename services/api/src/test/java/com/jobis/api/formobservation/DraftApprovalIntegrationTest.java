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
  Map<String,Object> savedMrs(String step) throws Exception {
    var prepared=body(agent(device,"drafts",mrsInput(step,false)).andExpect(status().isOk()));
    var approved=body(saveGrant((String)prepared.get("id"),mrsGrant(prepared),1).andExpect(status().isOk()));
    agent(device,"drafts/"+approved.get("id")+"/result",successReceipt(approved,consumeDraft(approved))).andExpect(status().isOk());return approved;
  }
  ResultActions nextStep(Map<String,Object> draft,long owner) throws Exception {
    return mvc.perform(post("/api/v1/automation-drafts/"+draft.get("id")+"/next-step").with(owner(owner)).with(csrf())
      .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(Map.of("expectedOwnerId",String.valueOf(owner),"approvalHash",draft.get("approvalHash")))));
  }
  @Test void verifiedStepCreatesOneChildAndPreservesOriginalThroughRetriesAndExpiry() throws Exception {
    var draft=savedMrs("2");var original=jdbc.queryForMap("SELECT * FROM automation_draft_preparation WHERE id=?",draft.get("id"));
    var target=jdbc.queryForObject("SELECT target_json FROM automation_input_job WHERE id=?",String.class,draft.get("inputJobId"));
    var first=body(nextStep(draft,1).andExpect(status().isOk()).andExpect(jsonPath("$.applicationUrl").value("https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=3")));
    assertThat(body(nextStep(draft,1).andExpect(status().isOk()))).isEqualTo(first);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_step_link",Integer.class)).isEqualTo(1);
    assertThat(jdbc.queryForMap("SELECT * FROM automation_draft_preparation WHERE id=?",draft.get("id"))).isEqualTo(original);
    assertThat(jdbc.queryForObject("SELECT target_json FROM automation_input_job WHERE id=?",String.class,first.get("id"))).isEqualTo(target);
    jdbc.update("UPDATE automation_input_job SET expires_at=DATEADD('MINUTE',-1,CURRENT_TIMESTAMP) WHERE id=?",first.get("id"));
    nextStep(draft,1).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(first.get("id"))).andExpect(jsonPath("$.state").value("expired"));
    getDraft(draft).andExpect(jsonPath("$.nextStep.available").value(false)).andExpect(jsonPath("$.nextStep.jobId").value(first.get("id")));
  }
  @Test void nextStepRequiresOwnerCsrfCurrentTargetAndActiveOriginalDevice() throws Exception {
    var draft=savedMrs("3");nextStep(draft,2).andExpect(status().isNotFound());
    mvc.perform(post("/api/v1/automation-drafts/"+draft.get("id")+"/next-step").with(owner(1)).contentType(MediaType.APPLICATION_JSON)
      .content(json.writeValueAsBytes(Map.of("expectedOwnerId","1","approvalHash",draft.get("approvalHash"))))).andExpect(status().isForbidden());
    var target=gateway.materialTarget("p","j");when(gateway.materialTarget("p","j")).thenReturn(Map.of("applicationUrl","https://wins21.recruiter.co.kr/v1/applicant/resume-form/99?step=3"));
    nextStep(draft,1).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DRAFT_TARGET_CHANGED"));
    when(gateway.materialTarget("p","j")).thenReturn(target);jdbc.update("UPDATE pc_question_device SET state='revoked' WHERE device_id=?",device.get("deviceId"));
    nextStep(draft,1).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("PC_DEVICE_REVOKED_OR_EXPIRED"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_step_link",Integer.class)).isZero();
  }
  @Test void latestReadbackControlsContinuationAndCannotReuseOlderSuccess() throws Exception {
    var draft=failedMrs(false);nextStep(draft,1).andExpect(status().isConflict());
    requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());var check=claimRecheck();
    agent(device,"drafts/rechecks/"+check.get("id")+"/result",recheckResult(check)).andExpect(status().isOk());
    getDraft(draft).andExpect(jsonPath("$.nextStep.available").value(true));
    var child=body(nextStep(draft,1).andExpect(status().isOk()));
    var claim=(Map<String,Object>)body(agent(device,"jobs/claim",Map.of()).andExpect(status().isOk())).get("job");assertThat(claim.get("id")).isEqualTo(child.get("id"));
    requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());
    agent(device,"jobs/"+child.get("id")+"/heartbeat",lease(claim)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_STEP_SOURCE_CHANGED"));
    getDraft(draft).andExpect(jsonPath("$.nextStep.available").value(false));
  }
  @Test void lastStageCannotCreateFinalSubmissionWork() throws Exception {
    var draft=savedMrs("4");nextStep(draft,1).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DRAFT_NEXT_STEP_UNAVAILABLE"));
    getDraft(draft).andExpect(jsonPath("$.nextStep.available").value(false));
  }
  @Test void linkedChildRequiresExactPageAndUsesItsStepForSaveAndRecheck() throws Exception {
    var parent=savedMrs("3");var child=body(nextStep(parent,1).andExpect(status().isOk()));
    var job=(Map<String,Object>)body(agent(device,"jobs/claim",Map.of()).andExpect(status().isOk())).get("job");
    var oi=observationInput();oi.put("fields",List.of(textField()));oi.put("pageUrl","https://wins21.recruiter.co.kr/v1/applicant/resume-form/99?step=4");
    var wrong=body(agent(device,"observations",oi).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",wrong.get("id"))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_STEP_PAGE_MISMATCH"));
    oi.put("id",UUID.randomUUID().toString());oi.put("pageUrl",child.get("applicationUrl"));
    var obs=body(agent(device,"observations",oi).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk());job.put("observationId",obs.get("id"));
    var selection=new HashMap<>(input());selection.put("files",List.of());selection.put("profile",List.of());
    var grant=grantInput(obs);grant.put("selection",selection);grant.put("previewHash",body(preview(selection,1)).get("previewHash"));grant.put("bindings",List.of(Map.of("fieldRef","question_1","materialRef","answer:"+document+":"+answer)));
    approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());agent(device,"jobs/"+job.get("id")+"/result",receiptInput(job,grant)).andExpect(status().isOk());
    var prepare=new HashMap<>((Map<String,Object>)parent.get("preparation"));prepare.put("id",UUID.randomUUID().toString());prepare.put("inputJobId",job.get("id"));prepare.put("sectorId","4");
    var before=new HashMap<>((Map<String,Object>)prepare.get("before"));before.put("targetSha256",FormWorkspaceService.hash(List.of("mrs-step.v1","12","4")));prepare.put("before",before);
    var prepared=body(agent(device,"drafts",prepare).andExpect(status().isOk()).andExpect(jsonPath("$.applicationUrl").value(child.get("applicationUrl"))));
    mrsSelection=selection;mrsMaterial="answer:"+document+":"+answer;
    var approved=body(saveGrant((String)prepared.get("id"),mrsGrant(prepared),1).andExpect(status().isOk()));var result=successReceipt(approved,consumeDraft(approved));
    result.put("status","needs_review");result.put("reason","PC_DRAFT_READBACK_UNAVAILABLE");result.put("fieldsVerified",0);result.put("manifestSha256",null);
    agent(device,"drafts/"+approved.get("id")+"/result",result).andExpect(status().isOk());
    requestRecheck(approved,recheckInput(approved),1).andExpect(status().isOk());assertThat(claimRecheck().get("applicationUrl")).isEqualTo(child.get("applicationUrl"));
  }
  Map<String,Object> failedMrs(boolean file) throws Exception {
    var prep=body(agent(device,"drafts",mrsInput(file?"2":"3",file)).andExpect(status().isOk()));
    var approved=body(saveGrant((String)prep.get("id"),mrsGrant(prep),1).andExpect(status().isOk()));
    var consumed=consumeDraft(approved);var result=successReceipt(approved,consumed);
    result.put("status","needs_review");result.put("reason","PC_DRAFT_READBACK_UNAVAILABLE");result.put("fieldsVerified",0);result.put("manifestSha256",null);
    agent(device,"drafts/"+approved.get("id")+"/result",result).andExpect(status().isOk());return approved;
  }
  Map<String,Object> recheckInput(Map<String,Object> draft){return new HashMap<>(Map.of("id",UUID.randomUUID().toString(),"expectedOwnerId","1","approvalHash",draft.get("approvalHash")));}
  ResultActions requestRecheck(Map<String,Object> draft,Map<String,Object> input,long owner) throws Exception {
    return mvc.perform(post("/api/v1/automation-drafts/"+draft.get("id")+"/rechecks").with(owner(owner)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input)));
  }
  Map<String,Object> claimRecheck() throws Exception {return (Map<String,Object>)body(agent(device,"drafts/rechecks/claim",Map.of()).andExpect(status().isOk())).get("recheck");}
  Map<String,Object> recheckResult(Map<String,Object> job){
    var body=new HashMap<String,Object>();body.put("leaseToken",job.get("leaseToken"));body.put("approvalHash",job.get("approvalHash"));
    body.put("observation",((Map<?,?>)job.get("approval")).get("after"));body.put("errorCode",null);body.put("writeAttempted",false);body.put("submissionAuthorized",false);return body;
  }
  ResultActions getDraft(Map<String,Object> draft) throws Exception {return mvc.perform(get("/api/v1/automation-drafts/"+draft.get("id")).with(owner(1)));}
  @Test void readonlyRecheckCorrectsViewWithoutChangingExpiredOriginalOrCreatingInput() throws Exception {
    var draft=failedMrs(false);jdbc.update("UPDATE automation_draft_preparation SET expires_at=DATEADD('MINUTE',-1,CURRENT_TIMESTAMP)");
    var original=jdbc.queryForMap("SELECT * FROM automation_draft_preparation WHERE id=?",draft.get("id"));
    int jobs=jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job",Integer.class);
    var input=recheckInput(draft);requestRecheck(draft,input,1).andExpect(status().isOk());requestRecheck(draft,input,1).andExpect(status().isOk());
    var job=claimRecheck();assertThat(job).isNotNull();var result=recheckResult(job);
    var observation=new HashMap<>((Map<String,Object>)result.get("observation"));observation.put("formSha256","f".repeat(64));result.put("observation",observation);
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("readback_verified")).andExpect(jsonPath("$.result.formMatchesOriginal").value(false));
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isOk());
    getDraft(draft).andExpect(jsonPath("$.state").value("readback_verified")).andExpect(jsonPath("$.executionState").value("needs_review")).andExpect(jsonPath("$.result.fieldsVerified").value(0)).andExpect(jsonPath("$.recheck.result.fieldsVerified").value(1));
    assertThat(jdbc.queryForMap("SELECT * FROM automation_draft_preparation WHERE id=?",draft.get("id"))).isEqualTo(original);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job",Integer.class)).isEqualTo(jobs);
    agent(device,"drafts/"+draft.get("id")+"/consume",Map.of("approvalHash",draft.get("approvalHash"))).andExpect(status().isConflict());
    result.put("errorCode","PC_DRAFT_RECHECK_UNAVAILABLE");agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isConflict());
  }
  @Test void recheckProtectsOwnerCsrfDeviceLeaseAndApproval() throws Exception {
    var draft=failedMrs(false);var input=recheckInput(draft);
    mvc.perform(post("/api/v1/automation-drafts/"+draft.get("id")+"/rechecks").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isForbidden());
    input.put("expectedOwnerId","2");requestRecheck(draft,input,2).andExpect(status().isNotFound());input.put("expectedOwnerId","1");
    input.put("approvalHash","f".repeat(64));requestRecheck(draft,input,1).andExpect(status().isConflict());input.put("approvalHash",draft.get("approvalHash"));requestRecheck(draft,input,1).andExpect(status().isOk());
    var conflict=new HashMap<>(input);conflict.put("approvalHash","f".repeat(64));requestRecheck(draft,conflict,1).andExpect(status().isConflict());
    requestRecheck(draft,recheckInput(draft),1).andExpect(status().isConflict());var job=claimRecheck();assertThat(claimRecheck()).isNull();
    var other=pc.begin("다른 PC","recheck-other");pc.approve(1,(String)other.get("connectionCode"));
    agent(other,"drafts/rechecks/"+job.get("id")+"/check",Map.of("leaseToken",job.get("leaseToken"))).andExpect(status().isForbidden());
    agent(device,"drafts/rechecks/"+job.get("id")+"/check",Map.of("leaseToken","f".repeat(64))).andExpect(status().isConflict());
    var result=recheckResult(job);result.put("writeAttempted",true);agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isBadRequest());
    result.put("writeAttempted",false);result.put("submissionAuthorized",true);agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isBadRequest());
  }
  @Test void mismatchAndWrongIdentityNeverCorrectTheOriginalState() throws Exception {
    var draft=failedMrs(false);requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());var job=claimRecheck();var result=recheckResult(job);
    var observation=new HashMap<>((Map<String,Object>)result.get("observation"));
    var field=new HashMap<>((Map<String,Object>)((List<?>)observation.get("fields")).getFirst());field.put("sha256","f".repeat(64));observation.put("fields",List.of(field));result.put("observation",observation);
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("needs_review")).andExpect(jsonPath("$.result.fieldsVerified").value(0));
    getDraft(draft).andExpect(jsonPath("$.state").value("needs_review")).andExpect(jsonPath("$.savedInSite").value(false));
    requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());job=claimRecheck();result=recheckResult(job);observation=new HashMap<>((Map<String,Object>)result.get("observation"));observation.put("principalSha256","f".repeat(64));result.put("observation",observation);
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isOk()).andExpect(jsonPath("$.result.reason").value("PC_DRAFT_RECHECK_IDENTITY_CHANGED"));
  }
  @Test void fileReferencesRemainReferencesAndMissingKeysAreRejected() throws Exception {
    var draft=failedMrs(true);requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());var job=claimRecheck();var result=recheckResult(job);
    var observation=new HashMap<>((Map<String,Object>)result.get("observation"));var field=new HashMap<>((Map<String,Object>)((List<?>)observation.get("fields")).getFirst());field.put("key","mrs-"+"b".repeat(24));observation.put("fields",List.of(field));result.put("observation",observation);
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isUnprocessableContent());
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",recheckResult(job)).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("readback_reference_verified")).andExpect(jsonPath("$.result.fileVerification").value("server_reference"));
    getDraft(draft).andExpect(jsonPath("$.state").value("readback_reference_verified"));
  }
  @Test void cancellationExpiryAndLoginFailureDoNotRenewWritePermission() throws Exception {
    var draft=failedMrs(false);var input=recheckInput(draft);requestRecheck(draft,input,1).andExpect(status().isOk());var job=claimRecheck();
    mvc.perform(delete("/api/v1/automation-drafts/"+draft.get("id")+"/rechecks/"+job.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isOk());
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",recheckResult(job)).andExpect(status().isConflict());
    requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());job=claimRecheck();jdbc.update("UPDATE automation_draft_recheck SET expires_at=DATEADD('MINUTE',-1,CURRENT_TIMESTAMP) WHERE id=?",job.get("id"));
    agent(device,"drafts/rechecks/"+job.get("id")+"/check",Map.of("leaseToken",job.get("leaseToken"))).andExpect(status().isConflict());
    requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());job=claimRecheck();var result=recheckResult(job);result.put("observation",null);result.put("errorCode","PC_DRAFT_RECHECK_LOGIN_REQUIRED");
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("needs_review"));
    getDraft(draft).andExpect(jsonPath("$.recheckHistory.length()").value(3)).andExpect(jsonPath("$.state").value("needs_review"));
  }
  private final String mrsKey="mrs-"+"a".repeat(24);
  private final String fairyKey="fairy-"+"a".repeat(24);
  Map<String,Object> fairyInput() throws Exception {return fairyInput(false);}
  Map<String,Object> fairyInput(boolean interrupted) throws Exception {return fairyInput(interrupted,false);}
  Map<String,Object> fairyInput(boolean interrupted,boolean pendingFile) throws Exception {
    String url="https://kimm.fairy.im/application/application-forms/12?page=3",row=UUID.randomUUID().toString();
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",url,"title","합성 공고","positionName","시험"));
    jdbc.update("INSERT INTO application_profile(member_id,revision,rows_enc,updated_at) VALUES(1,1,?,CURRENT_TIMESTAMP)",cipher.encrypt(json.writeValueAsString(List.of(Map.of("id",row,"kind","TRAINING","title","합성 교육","values",Map.of("name","고정 원문"))))));
    mrsSelection=new HashMap<>(input());if(!pendingFile)mrsSelection.put("files",List.of());mrsSelection.put("answers",List.of());mrsSelection.put("profile",List.of(Map.of("rowId",row,"fieldKey","name","revision",1)));mrsMaterial="profile:"+row+":name";
    var job=claimed();var oi=observationInput();oi.put("pageUrl",url);var field=new HashMap<>(textField());field.put("ref",fairyKey.replace("fairy-","fairy"));oi.put("fields",List.of(field));
    var obs=body(agent(device,"observations",oi).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk());job.put("observationId",obs.get("id"));
    var grant=grantInput(obs);grant.put("selection",mrsSelection);grant.put("previewHash",body(preview(mrsSelection,1)).get("previewHash"));grant.put("bindings",List.of(Map.of("fieldRef",field.get("ref"),"materialRef",mrsMaterial)));
    approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());
    if(interrupted)agent(device,"jobs/"+job.get("id")+"/failed",Map.of("leaseToken",job.get("leaseToken"),"errorCode","PC_INPUT_CHECK_REQUIRED")).andExpect(status().isOk());
    else agent(device,"jobs/"+job.get("id")+"/result",receiptInput(job,grant)).andExpect(status().isOk());
    return new HashMap<>(Map.of("id",UUID.randomUUID().toString(),"expectedOwnerId","1","inputJobId",job.get("id"),"adapterId","fairy-step.v1","sectorId","4",
      "before",Map.of("principalSha256","a".repeat(64),"targetSha256",FormWorkspaceService.hash(List.of("fairy-step.v1","12","4")),"formSha256","b".repeat(64),"state","draft","fields",List.of(Map.of("key",fairyKey,"kind","TEXT","sha256",FormObservationValidator.hash("")))),
      "questions",List.of(Map.of("key",fairyKey,"label","합성 교육명","maxLength",100))));
  }
  ResultActions interruptedSource(Map<String,Object> d,Object job) throws Exception {
    return mvc.perform(get(path(d,"drafts/recovery-source/"+job)).header("Authorization","Bearer "+d.get("credential")));
  }
  @Test void fairySelectionCodeIsBoundSeparatelyFromOriginalMaterial() throws Exception {
    var input=fairyInput();var before=new HashMap<>((Map<String,Object>)input.get("before"));
    var field=new HashMap<>(((List<Map<String,Object>>)before.get("fields")).getFirst());field.put("siteSelectionSha256",FormObservationValidator.hash(""));before.put("fields",List.of(field));input.put("before",before);
    var question=new HashMap<>(((List<Map<String,Object>>)input.get("questions")).getFirst());question.put("siteSelectionSha256",FormObservationValidator.hash("SYNTHETIC_CODE"));input.put("questions",List.of(question));
    var prepared=body(agent(device,"drafts",input).andExpect(status().isOk()));var grant=mrsGrant(prepared);grant.put("bindings",List.of(Map.of("key",fairyKey,"materialRef",mrsMaterial)));
    var approved=body(saveGrant((String)prepared.get("id"),grant,1).andExpect(status().isOk())
      .andExpect(jsonPath("$.approval.after.fields[0].sha256").value(FormObservationValidator.hash("고정 원문")))
      .andExpect(jsonPath("$.approval.before.fields[0].siteSelectionSha256").value(FormObservationValidator.hash("")))
      .andExpect(jsonPath("$.approval.after.fields[0].siteSelectionSha256").value(FormObservationValidator.hash("SYNTHETIC_CODE"))));
    agent(device,"drafts/"+approved.get("id")+"/result",successReceipt(approved,consumeDraft(approved))).andExpect(status().isOk());
  }
  @Test void fairySelectionProofMustBePresentInBothPreparationParts() throws Exception {
    var input=fairyInput();var question=new HashMap<>(((List<Map<String,Object>>)input.get("questions")).getFirst());question.put("siteSelectionSha256","d".repeat(64));input.put("questions",List.of(question));
    agent(device,"drafts",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DRAFT_SEARCH_PROOF_INVALID"));
  }
  Map<String,Object> recoveryInput() throws Exception {
    var input=fairyInput(true);var source=body(interruptedSource(device,input.get("inputJobId")).andExpect(status().isOk()));
    input.put("recovery",Map.of("sourceHash",source.get("sourceHash"),"fields",List.of(Map.of("key",fairyKey,"materialRef",mrsMaterial,"sha256",FormObservationValidator.hash("고정 원문")))));return input;
  }
  @Test void interruptedProfileRecoveryDoesNotGrantPendingFileUpload() throws Exception {
    var input=fairyInput(true,true);var result=body(interruptedSource(device,input.get("inputJobId")).andExpect(status().isOk())
      .andExpect(jsonPath("$.deferredFileCount").value(1)).andExpect(jsonPath("$.materials.length()").value(1))
      .andExpect(jsonPath("$.materials[0].kind").value("profile")).andExpect(jsonPath("$.bindings.length()").value(1)));
    input.put("recovery",Map.of("sourceHash",result.get("sourceHash"),"fields",List.of(Map.of("key",fairyKey,"materialRef",mrsMaterial,"sha256",FormObservationValidator.hash("고정 원문")))));
    agent(device,"drafts",input).andExpect(status().isOk());
    jdbc.update("UPDATE career_material SET revision=revision+1 WHERE id=?",material);
    interruptedSource(device,input.get("inputJobId")).andExpect(status().isConflict());
  }
  @Test void interruptedRecoveryUsesFreshApprovalAndNeverRewritesFailedInput() throws Exception {
    var input=recoveryInput();jdbc.update("UPDATE automation_input_job SET expires_at=DATEADD('MINUTE',-1,CURRENT_TIMESTAMP) WHERE id=?",input.get("inputJobId"));
    var original=jdbc.queryForMap("SELECT * FROM automation_input_job WHERE id=?",input.get("inputJobId"));
    var prepared=body(agent(device,"drafts",input).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("awaiting_approval")));
    var grant=mrsGrant(prepared);grant.put("bindings",List.of(Map.of("key",fairyKey,"materialRef",mrsMaterial)));
    var approved=body(saveGrant((String)prepared.get("id"),grant,1).andExpect(status().isOk()));
    var consumed=consumeDraft(approved);agent(device,"drafts/"+approved.get("id")+"/result",successReceipt(approved,consumed)).andExpect(status().isOk());
    assertThat(jdbc.queryForMap("SELECT * FROM automation_input_job WHERE id=?",input.get("inputJobId"))).isEqualTo(original);
    var duplicate=new HashMap<>(input);duplicate.put("id",UUID.randomUUID().toString());agent(device,"drafts",duplicate).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DRAFT_JOB_ALREADY_PREPARED"));
  }
  @Test void recoveryRejectsWrongReceiptOtherDeviceChangedSourceAndUnchangedNormalGate() throws Exception {
    var input=recoveryInput();var normal=new HashMap<>(input);normal.remove("recovery");agent(device,"drafts",normal).andExpect(status().isUnprocessableContent());
    var other=pc.begin("다른 PC","recovery-other");pc.approve(1,(String)other.get("connectionCode"));interruptedSource(other,input.get("inputJobId")).andExpect(status().isConflict());
    var recovery=new HashMap<>((Map<String,Object>)input.get("recovery"));recovery.put("fields",List.of(Map.of("key",fairyKey,"materialRef",mrsMaterial,"sha256","e".repeat(64))));input.put("recovery",recovery);
    agent(device,"drafts",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DRAFT_RECOVERY_RECEIPT_MISMATCH"));
    jdbc.update("UPDATE application_profile SET revision=revision+1 WHERE member_id=1");interruptedSource(device,input.get("inputJobId")).andExpect(status().isConflict());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_draft_preparation",Integer.class)).isZero();
  }
  @Test void fairyUsesExistingApprovalAndRevocationWithoutRewritingSource() throws Exception {
    var prepared=body(agent(device,"drafts",fairyInput()).andExpect(status().isOk()).andExpect(jsonPath("$.scope").value("fairy_approved_fields")));
    var grant=mrsGrant(prepared);grant.put("bindings",List.of(Map.of("key",fairyKey,"materialRef",mrsMaterial)));
    var approved=body(saveGrant((String)prepared.get("id"),grant,1).andExpect(status().isOk()));var consumed=consumeDraft(approved);
    assertThat(json.writeValueAsString(approved)).contains(FormObservationValidator.hash("고정 원문"));
    jdbc.update("UPDATE application_profile SET revision=2 WHERE member_id=1");
    agent(device,"drafts/"+approved.get("id")+"/check",Map.of("consumeToken",consumed.get("consumeToken"))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
  }
  @Test void fairyStageAndLegacyProviderCannotBeSubstituted() throws Exception {
    var input=fairyInput();input.put("sectorId","3");agent(device,"drafts",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DRAFT_SITE_TARGET_MISMATCH"));
    input.put("sectorId","4");input.put("adapterId","mrs-step.v1");agent(device,"drafts",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DRAFT_ADAPTER_UNSUPPORTED"));
  }
  Map<String,Object> savedFairy() throws Exception {
    var prepared=body(agent(device,"drafts",fairyInput()).andExpect(status().isOk()));
    var grant=mrsGrant(prepared);grant.put("bindings",List.of(Map.of("key",fairyKey,"materialRef",mrsMaterial)));
    var approved=body(saveGrant((String)prepared.get("id"),grant,1).andExpect(status().isOk()));
    agent(device,"drafts/"+approved.get("id")+"/result",successReceipt(approved,consumeDraft(approved))).andExpect(status().isOk());return approved;
  }
  @Test void fairyContinuationRequiresFreshReadAndPreservesSavedRecord() throws Exception {
    var draft=savedFairy();var original=jdbc.queryForMap("SELECT * FROM automation_draft_preparation WHERE id=?",draft.get("id"));
    getDraft(draft).andExpect(jsonPath("$.canRecheck").value(true)).andExpect(jsonPath("$.nextStep.available").value(false));
    requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());var job=claimRecheck();var result=recheckResult(job);
    result.put("nextUrl","https://kimm.fairy.im/application/application-forms/12?page=4");
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("readback_verified"));
    getDraft(draft).andExpect(jsonPath("$.nextStep.available").value(true)).andExpect(jsonPath("$.nextStep.step").value("5"));
    var child=body(nextStep(draft,1).andExpect(status().isOk()));assertThat(child.get("applicationUrl")).isEqualTo(result.get("nextUrl"));
    assertThat(body(nextStep(draft,1).andExpect(status().isOk()))).isEqualTo(child);
    assertThat(jdbc.queryForMap("SELECT * FROM automation_draft_preparation WHERE id=?",draft.get("id"))).isEqualTo(original);
  }
  @Test void fairyReadbackRejectsForeignSkippedAndSubmissionTargetsAndLastPageHasNoNext() throws Exception {
    var draft=savedFairy();requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());var job=claimRecheck();var result=recheckResult(job);
    for(String url:List.of("https://kimm.fairy.im/application/application-forms/99?page=4","https://kimm.fairy.im/application/application-forms/12?page=5","https://kimm.fairy.im/application/submit/12","https://other.fairy.im/application/application-forms/12?page=4")){
      result.put("nextUrl",url);agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isUnprocessableContent());
    }
    result.remove("nextUrl");agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isOk());
    getDraft(draft).andExpect(jsonPath("$.nextStep.available").value(false));nextStep(draft,1).andExpect(status().isConflict());
  }
  @Test void aFailedFreshReadDoesNotKeepShowingOldSuccessOrPermitNextStep() throws Exception {
    var draft=savedFairy();requestRecheck(draft,recheckInput(draft),1).andExpect(status().isOk());var job=claimRecheck();var result=recheckResult(job);
    result.put("observation",null);result.put("errorCode","PC_DRAFT_RECHECK_LOGIN_REQUIRED");
    agent(device,"drafts/rechecks/"+job.get("id")+"/result",result).andExpect(status().isOk());
    getDraft(draft).andExpect(jsonPath("$.state").value("needs_review")).andExpect(jsonPath("$.executionState").value("saved_verified")).andExpect(jsonPath("$.savedInSite").value(false)).andExpect(jsonPath("$.nextStep.available").value(false));
  }
  @Test void fairyEmploymentProofCannotBeReplacedByCareerStatement() throws Exception {
    var input=fairyInput();var key="fairy-"+"b".repeat(24);
    var before=new HashMap<>((Map<String,Object>)input.get("before"));before.put("fields",List.of(Map.of("key",key,"kind","FILE_REFERENCE","sha256","c".repeat(64),"size",0)));input.put("before",before);
    var question=new HashMap<String,Object>(Map.of("key",key,"label","경력증명서","kind","FILE_REFERENCE","purpose","CAREER_STATEMENT","sourceSha256","a".repeat(64),"referenceSha256","d".repeat(64),"size",3));input.put("questions",List.of(question));
    agent(device,"drafts",input).andExpect(status().isBadRequest());question.put("purpose","RESUME");agent(device,"drafts",input).andExpect(status().isUnprocessableContent());
    question.put("purpose","EMPLOYMENT_PROOF");var prep=body(agent(device,"drafts",input).andExpect(status().isOk()));
    jdbc.update("UPDATE career_material SET category='EMPLOYMENT_PROOF' WHERE id=?",material);
    var selection=new HashMap<>(input());selection.put("answers",List.of());selection.put("profile",List.of());var preview=body(preview(selection,1).andExpect(status().isOk()));
    var grant=new HashMap<String,Object>(Map.of("expectedOwnerId","1","preparationHash",prep.get("preparationHash"),"previewHash",preview.get("previewHash"),"selection",selection,"bindings",List.of(Map.of("key",key,"materialRef","file:"+material)),"allowSave",true));
    var approved=body(saveGrant((String)prep.get("id"),grant,1).andExpect(status().isOk()));
    assertThat(json.writeValueAsString(approved)).contains("FILE_REFERENCE");
    jdbc.update("UPDATE career_material SET category='CAREER_STATEMENT',revision=revision+1 WHERE id=?",material);
    agent(device,"drafts/"+prep.get("id")+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isConflict());
  }
  Map<String,Object> mrsSelection;
  @Test void fairyCertificateRequiresMatchingOriginalFileCategory() throws Exception {
    var input=fairyInput();var key="fairy-"+"b".repeat(24);
    var before=new HashMap<>((Map<String,Object>)input.get("before"));before.put("fields",List.of(Map.of("key",key,"kind","FILE_REFERENCE","sha256","c".repeat(64),"size",0)));input.put("before",before);
    input.put("questions",List.of(Map.of("key",key,"label","자격증 파일첨부","kind","FILE_REFERENCE","purpose","CERTIFICATE","sourceSha256","a".repeat(64),"referenceSha256","d".repeat(64),"size",3)));
    var prep=body(agent(device,"drafts",input).andExpect(status().isOk()));var selection=new HashMap<>(input());selection.put("answers",List.of());selection.put("profile",List.of());
    var grant=new HashMap<String,Object>(Map.of("expectedOwnerId","1","preparationHash",prep.get("preparationHash"),"previewHash",body(preview(selection,1)).get("previewHash"),"selection",selection,"bindings",List.of(Map.of("key",key,"materialRef","file:"+material)),"allowSave",true));
    saveGrant((String)prep.get("id"),grant,1).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DRAFT_FILE_PURPOSE_MISMATCH"));
    jdbc.update("UPDATE career_material SET category='CERTIFICATE' WHERE id=?",material);grant.put("previewHash",body(preview(selection,1)).get("previewHash"));
    saveGrant((String)prep.get("id"),grant,1).andExpect(status().isOk());
  }
  String mrsMaterial;
  Map<String,Object> mrsInput(String step) throws Exception {
    return mrsInput(step,step.equals("2"));
  }
  Map<String,Object> mrsInput(String step,boolean withFile) throws Exception {
    String url="https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step="+step;
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",url,"title","합성 공고","positionName","시험"));
    jdbc.update("UPDATE cover_letter SET items_enc=? WHERE id=?",cipher.encrypt(json.writeValueAsString(List.of(Map.of("id",answer,"question","질문","answer","고정 원문","maxLength",0)))),document);
    mrsSelection=new HashMap<>(input());mrsSelection.put("files",List.of());mrsSelection.put("answers",List.of());mrsSelection.put("profile",List.of());
    Map<String,Object> field=textField();String observed="question_1";
    if(withFile){mrsSelection.put("files",input().get("files"));mrsMaterial="file:"+material;field=fileField();observed="proof_1";
      if(step.equals("1")){
        jdbc.update("UPDATE career_material SET category='PHOTO' WHERE id=?",material);
        jdbc.update("UPDATE attachment_file SET mime_type='image/png',display_name='mock.png' WHERE id=?",file);
        field=new HashMap<>(field);field.put("filePurpose","PHOTO");field.put("label","증명사진");field.put("accept",List.of("image/png"));
      }
    }
    else if(!step.equals("4")){
      String row=UUID.randomUUID().toString();
      jdbc.update("INSERT INTO application_profile(member_id,revision,rows_enc,updated_at) VALUES(1,1,?,CURRENT_TIMESTAMP)",cipher.encrypt(json.writeValueAsString(List.of(Map.of("id",row,"kind","TRAINING","title","교육 1","values",Map.of("name","고정 원문"))))));
      mrsSelection.put("profile",List.of(Map.of("rowId",row,"fieldKey","name","revision",1)));mrsMaterial="profile:"+row+":name";
    }else{mrsSelection.put("answers",input().get("answers"));mrsMaterial="answer:"+document+":"+answer;}
    var job=claimed();var oi=observationInput();oi.put("pageUrl",url);oi.put("fields",List.of(field));
    var obs=body(agent(device,"observations",oi).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk());job.put("observationId",obs.get("id"));
    var grant=grantInput(obs);grant.put("selection",mrsSelection);grant.put("previewHash",body(preview(mrsSelection,1)).get("previewHash"));grant.put("bindings",List.of(Map.of("fieldRef",observed,"materialRef",mrsMaterial)));
    approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());agent(device,"jobs/"+job.get("id")+"/result",receiptInput(job,grant)).andExpect(status().isOk());
    Map<String,Object> savedField=withFile?Map.of("key",mrsKey,"kind","FILE_REFERENCE","sha256","c".repeat(64),"size",0):Map.of("key",mrsKey,"kind","TEXT","sha256",FormObservationValidator.hash(""));
    Map<String,Object> question=withFile?Map.of("key",mrsKey,"label","성적증명서","kind","FILE_REFERENCE","purpose","TRANSCRIPT","sourceSha256","a".repeat(64),"referenceSha256","d".repeat(64),"size",3):Map.of("key",mrsKey,"label","교육 또는 문항","maxLength",100);
    if(withFile&&step.equals("1")){question=new HashMap<>(question);question.put("purpose","PHOTO");question.put("label","증명사진");}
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
  @Test void mrsPhotoRequiresStepOneAndCurrentOwnedPhotoMaterial() throws Exception {
    var input=mrsInput("1",true);var prep=body(agent(device,"drafts",input).andExpect(status().isOk()));
    var granted=body(saveGrant((String)prep.get("id"),mrsGrant(prep),1).andExpect(status().isOk()));
    consumeDraft(granted);
    var wrong=new HashMap<>(input);wrong.put("id",UUID.randomUUID().toString());
    var question=new HashMap<>((Map<String,Object>)((List<?>)input.get("questions")).getFirst());
    question.put("purpose","TRANSCRIPT");wrong.put("questions",List.of(question));
    agent(device,"drafts",wrong).andExpect(status().isUnprocessableContent());
  }
  @Test void mrsPhotoStepDoesNotPermitChangingUnrelatedBasicInformation() throws Exception {
    var input=mrsInput("1",false);
    agent(device,"drafts",input).andExpect(status().isUnprocessableContent());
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
    jdbc.update("UPDATE cover_letter SET items_enc=? WHERE id=?",cipher.encrypt(json.writeValueAsString(List.of(Map.of("id",answer,"question","질문","answer","고정 원문","maxLength",0)))),document);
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
    jdbc.update("UPDATE cover_letter SET items_enc=? WHERE id=?",cipher.encrypt(json.writeValueAsString(List.of(Map.of("id",answer,"question","질문","answer","  한글\n원문 😀  ","maxLength",0)))),document);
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
  @Test void revokingDeviceEndsItsDraftsAndRechecks() throws Exception {
    var failed=failedMrs(false);var recheck=body(requestRecheck(failed,recheckInput(failed),1).andExpect(status().isOk()));
    var approved=approvedDraft();var consumed=approvedDraft();consumeDraft(consumed);
    revokeDevice().andExpect(status().isOk());
    // 승인만 한 초안은 철회, 실행권을 내준 초안은 저장 여부를 알 수 없어 확인 필요가 된다.
    getDraft(approved).andExpect(jsonPath("$.state").value("revoked"));
    getDraft(consumed).andExpect(jsonPath("$.state").value("needs_review")).andExpect(jsonPath("$.savedInSite").value(false));
    // 이미 끝난 초안은 그대로 두고, 기다리던 읽기 전용 재조회만 취소한다.
    assertThat(jdbc.queryForObject("SELECT state FROM automation_draft_preparation WHERE id=?",String.class,failed.get("id"))).isEqualTo("needs_review");
    assertThat(jdbc.queryForObject("SELECT state FROM automation_draft_recheck WHERE id=?",String.class,recheck.get("id"))).isEqualTo("cancelled");
    agent(device,"drafts/"+approved.get("id")+"/consume",Map.of("approvalHash",approved.get("approvalHash"))).andExpect(status().isUnauthorized());
    agent(device,"drafts/rechecks/claim",Map.of()).andExpect(status().isUnauthorized());
  }
}
