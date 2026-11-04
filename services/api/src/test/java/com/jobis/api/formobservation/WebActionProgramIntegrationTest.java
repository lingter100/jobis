package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:web-action-program;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none","spring.sql.init.mode=always","FORM_WORKSPACE_ENABLED=true","WEB_ACTION_PROGRAM_ENABLED=true",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-material-test-schema.sql,classpath:cover-letter-test-schema.sql,classpath:application-profile-test-schema.sql,classpath:input-approval-test-schema.sql,classpath:input-job-test-schema.sql,classpath:db/migration/V32__create_generic_action_program.sql"})
class WebActionProgramIntegrationTest extends InputApprovalIntegrationTest {
  @Autowired InputJobService jobs;
  record Prepared(Map<String,Object> job,Map<String,Object> program) {}
  Map<String,Object> programInput() throws Exception {
    pc.status((String)device.get("deviceId"),(String)device.get("credential"),true);
    var target=gateway.materialTarget("p","j");
    when(gateway.actionTarget("p","j")).thenReturn(new FormWorkspaceGateway.ActionTarget(target,Map.of("company","합성회사","posting","공고","position","직무")));
    var preview=body(preview(input(),1).andExpect(status().isOk()));
    return Map.of("id",UUID.randomUUID().toString(),"deviceId",device.get("deviceId"),"expectedOwnerId","1","selection",input(),"previewHash",preview.get("previewHash"),"maxSteps",20);
  }
  ResultActions approveProgram(String job,Map<String,Object> input) throws Exception {
    return mvc.perform(post("/api/v1/automation-input/jobs/"+job+"/action-program").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input)));
  }
  Prepared readyProgram() throws Exception {
    String job=UUID.randomUUID().toString();var program=body(approveProgram(job,programInput()).andExpect(status().isOk()));
    var claimed=(Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential"),true).get("job");
    assertThat(claimed.get("executionMode")).isEqualTo("generic-action.v1");return new Prepared(claimed,program);
  }
  Map<String,Object> deviceBody(Prepared prepared) {
    return new HashMap<>(Map.of("leaseToken",prepared.job.get("leaseToken"),"expectedOwnerId","1","programId",prepared.program.get("id")));
  }
  ResultActions pcAction(Prepared prepared,String action,Map<String,Object> input) throws Exception {
    return agent(device,"jobs/"+prepared.job.get("id")+"/actions/"+action,input);
  }
  Map<String,Object> proposal(Prepared prepared,int sequence) throws Exception {
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","fill","element_ref","e0"),"synthetic"));
    return body(pcAction(prepared,"suggest",proposalInput(prepared,sequence)).andExpect(status().isOk()));
  }
  Map<String,Object> proposalInput(Prepared prepared,int sequence) {
    var request=new HashMap<String,Object>();request.put("leaseToken",prepared.job.get("leaseToken"));request.put("expectedOwnerId","1");
    request.put("siteSessionId","00000000-0000-4000-8000-000000000214");request.put("pageOrigin","https://careers.example.com");request.put("pageRevision","b".repeat(64));
    request.put("sequence",sequence);request.put("goal","승인 원문 입력");request.put("history",List.of());
    request.put("elements",List.of(Map.of("ref","e0","tag","textarea","role","textbox","name","질문","valuePresent",false)));
    return request;
  }
  Map<String,Object> bound(Prepared prepared,Map<String,Object> proposal) {
    var request=deviceBody(prepared);for(String key:List.of("sequence","siteSessionId","observationHash","pageRevision"))request.put(key,proposal.get(key));
    request.put("action",proposal.get("suggestion"));return request;
  }
  Map<String,Object> resolve(Prepared prepared,Map<String,Object> proposal) throws Exception {
    when(gateway.suggestMaterials(any())).thenReturn(Map.of("contract_version","material-match.v1","model_ref","synthetic",
        "suggestions",List.of(Map.of("field_ref","q0","material_ref","r0"))));
    return body(pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isOk()));
  }
  Map<String,Object> authorization(Prepared prepared,Map<String,Object> proposal,Map<String,Object> material) {
    var plan=new LinkedHashMap<String,Object>();plan.put("operationId","f".repeat(64));plan.put("ownerId","1");plan.put("jobId",prepared.job.get("id"));
    plan.put("siteSessionId",proposal.get("siteSessionId"));plan.put("origin","https://careers.example.com");plan.put("pageUrl","https://careers.example.com/apply/step2");
    plan.put("pageRevision",proposal.get("pageRevision"));plan.put("action",proposal.get("suggestion"));plan.put("operation","fill");
    plan.put("materialRef",material.get("materialRef"));plan.put("sourceSha256",material.get("sha256"));
    var request=deviceBody(prepared);request.put("sequence",proposal.get("sequence"));request.put("siteSessionId",proposal.get("siteSessionId"));
    request.put("observationHash",proposal.get("observationHash"));request.put("plan",plan);request.put("requestSha256",FormWorkspaceService.hash(plan));return request;
  }
  Prepared readyEducationProgram(String field,String value) throws Exception {
    String row=UUID.randomUUID().toString();
    mvc.perform(put("/api/v1/application-profile").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON)
        .content(json.writeValueAsBytes(Map.of("expectedOwnerId","1","revision",0,"rows",List.of(Map.of("id",row,"kind","EDUCATION","title","합성 학력","values",Map.of(field,value))))))).andExpect(status().isOk());
    var input=new HashMap<>(programInput());var selection=new HashMap<>(input());selection.put("answers",List.of());selection.put("files",List.of());
    selection.put("profile",List.of(Map.of("rowId",row,"fieldKey",field,"revision",1)));
    var preview=body(preview(selection,1).andExpect(status().isOk()));input.put("selection",selection);input.put("previewHash",preview.get("previewHash"));
    String job=UUID.randomUUID().toString();var program=body(approveProgram(job,input).andExpect(status().isOk()));
    return new Prepared((Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential"),true).get("job"),program);
  }
  Map<String,Object> controlProposal(Prepared prepared,int sequence,String action,Map<String,Object> element) throws Exception {
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action",action,"element_ref","e0"),"synthetic"));
    var request=proposalInput(prepared,sequence);request.put("elements",List.of(element));
    return body(pcAction(prepared,"suggest",request).andExpect(status().isOk()));
  }
  @Test void nativeSelectRequiresVisibleExactOptionWhileComboboxKeepsScopedOriginalForPcSelection() throws Exception {
    var prepared=readyEducationProgram("school","합성 검증대학교");
    var nativeProposal=controlProposal(prepared,1,"select",Map.of("ref","e0","tag","select","role","combobox","name","학교","options",List.of()));
    when(gateway.suggestMaterials(any())).thenReturn(Map.of("contract_version","material-match.v1","suggestions",List.of(Map.of("field_ref","q0","material_ref","r0"))));
    pcAction(prepared,"resolve",bound(prepared,nativeProposal)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_OPTION_REQUIRES_REVIEW"));
    var combo=controlProposal(prepared,2,"select",Map.of("ref","e0","tag","input","role","combobox","name","학교 검색","valuePresent",false,"options",List.of()));
    var original=resolve(prepared,combo);assertThat(original.get("text")).isEqualTo("합성 검증대학교");
    var authorization=authorization(prepared,combo,original);((Map<String,Object>)authorization.get("plan")).put("operation","select");authorization.put("requestSha256",FormWorkspaceService.hash(authorization.get("plan")));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk()).andExpect(jsonPath("$.requests").isEmpty());
    assertThat(jdbc.queryForObject("SELECT action_name FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("select");
  }
  @Test void comboboxExistingDifferentValueIsNotOverwritten() throws Exception {
    var prepared=readyEducationProgram("school","합성 검증대학교");
    var proposal=controlProposal(prepared,1,"select",Map.of("ref","e0","tag","input","role","combobox","name","학교 검색","valuePresent",true,"stateSha256","a".repeat(64)));
    when(gateway.suggestMaterials(any())).thenReturn(Map.of("contract_version","material-match.v1","suggestions",List.of(Map.of("field_ref","q0","material_ref","r0"))));
    pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EXISTING_VALUE_CONFLICT"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease",Integer.class)).isZero();
  }
  @Test void ariaRadioClickRequiresTheApprovedProfileSelection() throws Exception {
    var prepared=readyEducationProgram("degree","석사");
    var proposal=controlProposal(prepared,1,"click",Map.of("ref","e0","tag","button","role","radio","name","석사","checked",false,"valuePresent",false));
    var original=resolve(prepared,proposal);assertThat(original.get("text")).isEqualTo("석사");
    var authorization=authorization(prepared,proposal,original);((Map<String,Object>)authorization.get("plan")).put("operation","check");authorization.put("requestSha256",FormWorkspaceService.hash(authorization.get("plan")));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT action_name FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("check");
  }
  @Test void programApprovalIsAtomicWithJobAndStoresOnlyReferences() throws Exception {
    String job=UUID.randomUUID().toString();var input=programInput();var first=body(approveProgram(job,input).andExpect(status().isOk()));
    assertThat(body(approveProgram(job,input).andExpect(status().isOk()))).isEqualTo(first);
    assertThat(jdbc.queryForObject("SELECT selection_json FROM automation_action_program WHERE job_id=?",String.class,job)).doesNotContain("한글","storage_key","credential");
    assertThat(jobs.claim((String)device.get("deviceId"),(String)device.get("credential")).get("job")).isNull();
    var claimed=(Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential"),true).get("job");
    assertThat(claimed.get("executionMode")).isEqualTo("generic-action.v1");
    assertThat(((Map<?,?>)claimed.get("actionProgram")).get("id")).isEqualTo(first.get("id"));
    var prepared=new Prepared(claimed,first);
    assertThat(body(pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isOk()))).isEqualTo(first);
    jdbc.update("UPDATE automation_input_job SET state='applying' WHERE id=?",job);
    assertThat(body(approveProgram(job,input).andExpect(status().isOk()))).isEqualTo(first);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_program WHERE job_id=?",Integer.class,job)).isEqualTo(1);
  }
  @Test void programApprovalNeedsWebCsrfAndCorrectMaterialScope() throws Exception {
    String job=UUID.randomUUID().toString();var input=programInput();
    mvc.perform(post("/api/v1/automation-input/jobs/"+job+"/action-program").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isForbidden());
    var invalid=new HashMap<>(input);invalid.put("previewHash","f".repeat(64));approveProgram(job,invalid).andExpect(status().isConflict());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job WHERE id=?",Integer.class,job)).isZero();
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_program WHERE job_id=?",Integer.class,job)).isZero();
  }
  @Test void programActionModelReceivesApprovedDescriptionsWithoutOriginalsOrIdentifiers() throws Exception {
    var prepared=readyProgram();
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{
      Map<String,Object> payload=call.getArgument(0);String text=json.writeValueAsString(payload);
      assertThat(payload.get("schema_version")).isEqualTo("web-action.model-observation.v3");
      assertThat(text).contains("합성회사","직무","질문","성적증명서","TRANSCRIPT","application/pdf","r0","r1")
          .doesNotContain("한글","원문","proof.pdf","storage_key",document,answer,material,file,"credential","leaseToken");
      assertThat(payload.get("execution_state")).isEqualTo(Map.of("save_status","requested","readback_status","not_checked"));
      return new FormWorkspaceGateway.ActionSuggestion(Map.of("action","fill","element_ref","e0"),"synthetic");
    });
    var request=proposalInput(prepared,1);request.put("goal","선택 자료 입력");request.put("executionState",Map.of("saveStatus","requested","readbackStatus","not_checked"));
    pcAction(prepared,"suggest",request).andExpect(status().isOk()).andExpect(jsonPath("$.approvedMaterials.length()").value(2))
        .andExpect(jsonPath("$.target.company").value("합성회사")).andExpect(jsonPath("$.inputAuthorized").value(false));
  }
  @Test void programActionDiscardsInferenceWhenApprovedSourceChangesDuringModelCall() throws Exception {
    var prepared=readyProgram();
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{
      jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);
      return new FormWorkspaceGateway.ActionSuggestion(Map.of("action","fill","element_ref","e0"),"synthetic");
    });
    pcAction(prepared,"suggest",proposalInput(prepared,1)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
  }
  @Test void programNeedsRecentAuthenticatedCapabilityAndOldAppCannotClaimIt() throws Exception {
    String path="/api/v1/pc-question-agent/devices/"+device.get("deviceId");String job=UUID.randomUUID().toString();var input=programInput();
    pc.status((String)device.get("deviceId"),(String)device.get("credential"));
    assertThat(pc.list(1).getFirst().get("capabilities")).isEqualTo(List.of());
    approveProgram(job,input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_DEVICE_UPGRADE_REQUIRED"));
    mvc.perform(get(path).header("X-Jobis-Capabilities","generic-action.v1")).andExpect(status().isUnauthorized());
    assertThat(pc.list(1).getFirst().get("capabilities")).isEqualTo(List.of());
    mvc.perform(get(path).header("Authorization","Bearer "+device.get("credential")).header("X-Jobis-Capabilities","generic-action.v1")).andExpect(status().isOk());
    assertThat(pc.list(1).getFirst().get("capabilities")).isEqualTo(List.of("generic-action.v1"));
    jdbc.update("UPDATE pc_question_device SET generic_action_seen_at=? WHERE device_id=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(121)),device.get("deviceId"));
    assertThat(pc.list(1).getFirst().get("capabilities")).isEqualTo(List.of());
    pc.status((String)device.get("deviceId"),(String)device.get("credential"),true);
    approveProgram(job,input).andExpect(status().isOk());
    agent(device,"jobs/claim",Map.of()).andExpect(status().isOk()).andExpect(jsonPath("$.job").isEmpty());
    mvc.perform(post(path+"/input/jobs/claim").header("Authorization","Bearer "+device.get("credential")).header("X-Jobis-Capabilities","generic-action.v1"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.job.executionMode").value("generic-action.v1"));
  }
  @Test void programResolvesExactOriginalAndIssuesEachActionOnlyOnceWithReceiptAck() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    assertThat(material.get("text")).isEqualTo("  한글\r\n원문 😀  ");assertThat(material.get("approved")).isEqualTo(true);
    var authorize=authorization(prepared,proposal,material);
    pcAction(prepared,"authorize",authorize).andExpect(status().isOk()).andExpect(jsonPath("$.requests").isEmpty());
    pcAction(prepared,"authorize",authorize).andExpect(status().isConflict());
    // 원문 재확인은 issued 상태에서도 가능하지만 실행권을 재발급하지 않는다.
    assertThat(resolve(prepared,proposal).get("sha256")).isEqualTo(material.get("sha256"));
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","fill");receipt.put("verified",true);receipt.put("status","input_verified");receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);
    var first=body(pcAction(prepared,"receipt",ack).andExpect(status().isOk()));
    assertThat(first.get("receiptSha256")).isEqualTo(FormWorkspaceService.hash(receipt));
    assertThat(body(pcAction(prepared,"receipt",ack).andExpect(status().isOk()))).isEqualTo(first);
    receipt.put("status","changed");pcAction(prepared,"receipt",ack).andExpect(status().isConflict());
    pcAction(prepared,"authorize",authorize).andExpect(status().isConflict());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    receipt.put("status","input_verified");
    var readback=new LinkedHashMap<String,Object>();readback.put("schemaVersion","generic-readback.v1");readback.put("status","verified");
    readback.put("freshContext",true);readback.put("writeRequests",0);readback.put("files",List.of());
    var field=new LinkedHashMap<String,Object>();field.put("operationId","f".repeat(64));field.put("materialRef",material.get("materialRef"));field.put("sourceSha256",material.get("sha256"));field.put("status","missing");
    readback.put("fields",List.of(field));var result=deviceBody(prepared);result.put("status","save_requested_unverified");result.put("receipts",List.of(receipt));result.put("submissionAuthorized",false);result.put("readback",readback);
    pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_READBACK_INCOMPLETE"));
    field.put("status","exact_match");field.put("sourceSha256","0".repeat(64));pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent());
    field.put("sourceSha256",material.get("sha256"));
    result.put("receipts",List.of(receipt,receipt));pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECEIPT_DUPLICATE"));
    result.put("receipts",List.of(receipt));
    var recorded=body(pcAction(prepared,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.readback.status").value("verified"))
        .andExpect(jsonPath("$.persisted").value(false)).andExpect(jsonPath("$.receipts[0].verified").value(true)));
    assertThat(json.writeValueAsString(recorded)).doesNotContain("한글","credential","leaseToken");
    assertThat(body(pcAction(prepared,"result",result).andExpect(status().isOk()))).isEqualTo(recorded);
    jdbc.update("UPDATE automation_input_job SET lease_until=? WHERE id=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),prepared.job.get("id"));
    assertThat(body(pcAction(prepared,"result",result).andExpect(status().isOk()))).isEqualTo(recorded);
    assertThat(body(pcAction(prepared,"receipt",ack).andExpect(status().isOk()))).isEqualTo(first);
    result.put("status","needs_review");pcAction(prepared,"result",result).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESULT_CONFLICT"));
    result.put("status","save_requested_unverified");result.put("leaseToken","0".repeat(64));
    pcAction(prepared,"result",result).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_JOB_LEASE_INVALID"));
    var stopped=jobs.get(1,(String)prepared.job.get("id"));assertThat(stopped.get("state")).isEqualTo("needs_review");
    assertThat(stopped.get("executionMode")).isEqualTo("generic-action.v1");
    assertThat(((Map<?,?>)stopped.get("result")).get("readback")).isNotNull();
  }
  @Test void programChangedMaterialRevocationAndWrongSourcePreventAuthorization() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);
    ((Map<String,Object>)authorization.get("plan")).put("sourceSha256","e".repeat(64));
    authorization.put("requestSha256",FormWorkspaceService.hash(authorization.get("plan")));
    pcAction(prepared,"authorize",authorization).andExpect(status().isConflict());
    jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);
    pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isConflict());
    mvc.perform(delete("/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-program?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isNoContent());
    pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isConflict());
    var cancelled=jobs.get(1,(String)prepared.job.get("id"));assertThat(cancelled.get("state")).isEqualTo("cancelled");
    assertThat(cancelled.get("executionMode")).isEqualTo("generic-action.v1");
    assertThat(jobs.claim((String)device.get("deviceId"),(String)device.get("credential")).get("job")).isNull();
    mvc.perform(delete("/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-program?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isNoContent());
  }
  @Test void programCancelAfterIssuedActionKeepsPartialInputUncertaintyAndFreesDevice() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isOk());
    mvc.perform(delete("/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-program?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isNoContent());
    var stopped=jobs.get(1,(String)prepared.job.get("id"));assertThat(stopped.get("state")).isEqualTo("needs_review");
    assertThat(stopped.get("executionMode")).isEqualTo("generic-action.v1");
    approveProgram(UUID.randomUUID().toString(),programInput()).andExpect(status().isOk());
  }
  @Test void programStoresIncompleteCoverageWithoutClaimingSavedAndRejectsWrongInventoryCount() throws Exception {
    var prepared=readyProgram();var completion=new LinkedHashMap<String,Object>();completion.put("schemaVersion","generic-completion.v1");
    completion.put("blocked",false);completion.put("approvedFileCount",1);completion.put("missingRequired",List.of(Map.of("elementRef","e7","label","학력","kind","field")));
    completion.put("mismatchedApproved",List.of());completion.put("pendingUploads",List.of());completion.put("unresolvedFiles",List.of(Map.of("elementRef","e8","label","증빙","required",false,"approvedCandidateCount",1,"reason","approved_material_not_matched")));
    var result=deviceBody(prepared);result.put("status","needs_review");result.put("receipts",List.of());result.put("submissionAuthorized",false);result.put("completion",completion);
    pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_COMPLETION_INVALID"));
    completion.put("blocked",true);completion.put("approvedFileCount",0);
    pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_COMPLETION_CHANGED"));
    completion.put("approvedFileCount",1);
    pcAction(prepared,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.completion.blocked").value(true)).andExpect(jsonPath("$.persisted").value(false));
    var stored=(Map<?,?>)jobs.get(1,(String)prepared.job.get("id")).get("result");
    assertThat(((Map<?,?>)stored.get("completion")).get("missingRequired")).isEqualTo(completion.get("missingRequired"));
  }
  @Test void programNetworkLeaseBindsVerifiedRequestOnceAndStoresNoRawUrl() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    var grant=body(pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isOk()));
    var request=new LinkedHashMap<String,Object>();request.put("method","POST");request.put("url","https://careers.example.com/api/form/value?private-marker=1");
    request.put("bodySha256","a".repeat(64));request.put("sizeBytes",80);request.put("contentType","application/json");
    var proof=new LinkedHashMap<String,Object>();proof.put("verifier","generic-request.v1");proof.put("effect","field_update");proof.put("elementRef","e0");
    proof.put("sourceSha256",material.get("sha256"));proof.put("materialHashes",List.of(material.get("sha256")));
    proof.put("originalPreserved",true);proof.put("finalSubmission",false);proof.put("draftIntentVerified",false);
    proof.put("proofSha256",FormWorkspaceService.hash(Map.of("request",request,"proof",new LinkedHashMap<>(proof))));
    var input=deviceBody(prepared);input.put("leaseId",grant.get("leaseId"));input.put("operationId","f".repeat(64));
    for(String key:List.of("sequence","siteSessionId","observationHash","pageRevision"))input.put(key,proposal.get(key));
    input.put("request",request);input.put("proof",proof);
    pcAction(prepared,"request-authorize",input).andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1)).andExpect(jsonPath("$.bodySha256").value("a".repeat(64)));
    pcAction(prepared,"request-authorize",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_ALREADY_GRANTED"));
    assertThat(jdbc.queryForObject("SELECT request_grants_json FROM automation_action_lease WHERE id=?",String.class,grant.get("leaseId"))).doesNotContain("private-marker","careers.example.com");
    request.put("bodySha256","b".repeat(64));pcAction(prepared,"request-authorize",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_PROOF_INVALID"));
    request.put("url","https://another.example.com/upload");pcAction(prepared,"request-authorize",input).andExpect(status().isUnprocessableContent());
    request.put("url","https://careers.example.com/finalize");pcAction(prepared,"request-authorize",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_SUBMISSION_FORBIDDEN"));
    proof.put("finalSubmission",true);pcAction(prepared,"request-authorize",input).andExpect(status().isUnprocessableContent());
  }
}
