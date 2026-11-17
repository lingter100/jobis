package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:input-job;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none","spring.sql.init.mode=always","FORM_WORKSPACE_ENABLED=true",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-material-test-schema.sql,classpath:cover-letter-test-schema.sql,classpath:application-profile-test-schema.sql,classpath:input-approval-test-schema.sql,classpath:input-job-test-schema.sql"})
class InputJobIntegrationTest extends InputApprovalIntegrationTest {
  @org.springframework.beans.factory.annotation.Autowired InputJobService inputJobs;
  @org.springframework.beans.factory.annotation.Autowired FormWorkspaceService formWork;
  Map<String,Object> createInput() { return new HashMap<>(Map.of("id",UUID.randomUUID().toString(),"expectedOwnerId","1","deviceId",device.get("deviceId"),"postingId","p","positionId","j")); }
  ResultActions web(String suffix,Object input) throws Exception { return mvc.perform(post("/api/v1/automation-input/jobs"+suffix).with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))); }
  Map<String,Object> queued() throws Exception { return body(web("",createInput()).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("queued"))); }
  Map<String,Object> claimed() throws Exception { queued();return (Map<String,Object>)body(agent(device,"jobs/claim",Map.of()).andExpect(status().isOk())).get("job"); }
  Map<String,Object> lease(Map<String,Object> job) { return Map.of("leaseToken",job.get("leaseToken")); }
  @Test void onlyUnexpiredQuestionJobsBlockInputCreationAndResume()throws Exception{
    String question=UUID.randomUUID().toString(),deviceId=(String)device.get("deviceId");
    jdbc.update("INSERT INTO pc_question_job(job_id,device_id,state,expires_at) VALUES(?,?,'running',?)",question,deviceId,Timestamp.from(Instant.now().plusSeconds(120)));
    web("",createInput()).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_DEVICE_BUSY"));
    jdbc.update("UPDATE pc_question_job SET expires_at=? WHERE job_id=?",Timestamp.from(Instant.now().minusSeconds(30)),question);
    var created=queued();String id=(String)created.get("id"),oldToken="a".repeat(64);
    jdbc.update("UPDATE automation_input_job SET state='needs_review',lease_hash=? WHERE id=?",FormObservationValidator.hash(oldToken),id);
    var target=FormObservationValidator.read(jdbc.queryForObject("SELECT target_json FROM automation_input_job WHERE id=?",String.class,id));
    jdbc.execute("CREATE TABLE IF NOT EXISTS automation_action_recheck(id CHAR(36) PRIMARY KEY,device_id CHAR(36),state VARCHAR(24))");
    jdbc.update("UPDATE pc_question_job SET state='waiting_auth',expires_at=? WHERE job_id=?",Timestamp.from(Instant.now().plusSeconds(120)),question);
    assertThatThrownBy(()->formWork.tx.executeWithoutResult(tx->inputJobs.actionResumeValidate(1,deviceId,id,oldToken,target))).hasMessage("INPUT_DEVICE_BUSY");
    jdbc.update("UPDATE pc_question_job SET expires_at=? WHERE job_id=?",Timestamp.from(Instant.now().minusSeconds(30)),question);
    formWork.tx.executeWithoutResult(tx->inputJobs.actionResumeValidate(1,deviceId,id,oldToken,target));
    // busy 판정만 한다. 별도 문항 결과나 저장된 상태를 쓰기 요청 없이 바꾸지 않는다.
    assertThat(jdbc.queryForObject("SELECT state FROM pc_question_job WHERE job_id=?",String.class,question)).isEqualTo("waiting_auth");
  }
  Map<String,Object> ready(Map<String,Object> job) throws Exception {
    var obs=observe();agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("awaiting_approval"));
    job.put("observationId",obs.get("id"));
    var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());return grant;
  }
  void start(Map<String,Object> job,Map<String,Object> grant) throws Exception { web("/"+job.get("id")+"/start",Map.of("expectedOwnerId","1","approvalId",grant.get("id"))).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("input_queued"));job.put("approvalId",grant.get("id")); }
  ResultActions begin(Map<String,Object> job) throws Exception { return agent(device,"jobs/"+job.get("id")+"/begin",Map.of("leaseToken",job.get("leaseToken"),"approvalId",job.get("approvalId"),"observationId",job.get("observationId"))); }
  Map<String,Object> nextObservationInput(Map<String,Object> job) throws Exception {
    var prior=body(mvc.perform(get("/api/v1/automation-input/observations/"+job.get("observationId")).with(owner(1))));
    var input=new HashMap<>((Map<String,Object>)prior.get("observation"));input.put("id",UUID.randomUUID().toString());input.put("pageRevision",FormObservationValidator.hash(UUID.randomUUID().toString()));return input;
  }
  Map<String,Object> reviewInput(Map<String,Object> job,Map<String,Object> grant,Map<String,Object> obs) throws Exception {
    var body=receiptInput(job,grant);body.put("approvalId",grant.get("id"));body.put("observationId",obs.get("id"));return body;
  }
  Map<String,Object> receiptInput(Map<String,Object> job,Map<String,Object> grant) throws Exception {
    var preview=body(preview((Map<String,Object>)grant.get("selection"),1).andExpect(status().isOk()));
    var hashes=new HashMap<String,Object>();
    for(var item:(List<Map<String,Object>>)preview.get("materials"))hashes.put((String)item.get("materialRef"),"file".equals(item.get("kind"))?((Map<?,?>)item.get("file")).get("sha256"):item.get("sha256"));
    var receipts=((List<Map<String,Object>>)grant.get("bindings")).stream().map(b->Map.of("fieldRef",b.get("fieldRef"),"materialRef",b.get("materialRef"),"sha256",hashes.get(b.get("materialRef")),"inputVerified",true,"persisted",false,"submissionAuthorized",false)).toList();
    return new HashMap<>(Map.of("leaseToken",job.get("leaseToken"),"approvalId",grant.get("id"),"observationId",grant.get("observationId"),"receipts",receipts));
  }
  @Test void authenticationWaitKeepsLeaseAndDeadlineWithoutReclaimOrEarlyObservation() throws Exception {
    var job=claimed();String prefix="jobs/"+job.get("id");
    for(int i=0;i<2;i++)agent(device,prefix+"/auth-required",lease(job)).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("waiting_auth"));
    agent(device,prefix+"/heartbeat",lease(job)).andExpect(status().isOk()).andExpect(jsonPath("$.expiresAt").value(job.get("expiresAt")));
    agent(device,"jobs/claim",Map.of()).andExpect(status().isOk()).andExpect(jsonPath("$.job").isEmpty());
    web("",createInput()).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_DEVICE_BUSY"));
    agent(device,prefix+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",observe().get("id"))).andExpect(status().isConflict());
    for(int i=0;i<2;i++)agent(device,prefix+"/auth-resumed",lease(job)).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("observing"));
    var grant=ready(job);agent(device,prefix+"/auth-required",lease(job)).andExpect(status().isConflict());
    start(job,grant);begin(job).andExpect(status().isOk());
    agent(device,prefix+"/auth-resumed",lease(job)).andExpect(status().isConflict());
  }
  @Test void cancelledOrExpiredAuthenticationWaitCannotResume() throws Exception {
    var job=claimed();String prefix="jobs/"+job.get("id");
    agent(device,prefix+"/auth-required",lease(job)).andExpect(status().isOk());
    mvc.perform(delete("/api/v1/automation-input/jobs/"+job.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(jsonPath("$.state").value("cancelled"));
    agent(device,prefix+"/auth-resumed",lease(job)).andExpect(status().isConflict());
    job=claimed();prefix="jobs/"+job.get("id");agent(device,prefix+"/auth-required",lease(job)).andExpect(status().isOk());
    jdbc.update("UPDATE automation_input_job SET lease_until=? WHERE id=?",Timestamp.from(Instant.now().minusSeconds(1)),job.get("id"));
    agent(device,prefix+"/heartbeat",lease(job)).andExpect(jsonPath("$.state").value("expired"));
    agent(device,prefix+"/auth-resumed",lease(job)).andExpect(status().isConflict());
  }
  @Test void authenticationEventsRequireSameDeviceAndLease() throws Exception {
    var job=claimed();var other=pc.begin("다른 PC","auth-wait");pc.approve(1,(String)other.get("connectionCode"));
    agent(other,"jobs/"+job.get("id")+"/auth-required",lease(job)).andExpect(status().isForbidden());
    agent(device,"jobs/"+job.get("id")+"/auth-required",Map.of("leaseToken","f".repeat(64))).andExpect(status().isConflict());
  }
  @Test void queueObservationApprovalInputAndReceiptKeepSeparateStates() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk()).andExpect(jsonPath("$.job.state").value("applying"));
    var result=receiptInput(job,grant);String route="jobs/"+job.get("id")+"/result";
    agent(device,route,result).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("input_verified")).andExpect(jsonPath("$.persisted").value(false));
    agent(device,route,result).andExpect(status().isOk());
    mvc.perform(get("/api/v1/automation-input/jobs/"+job.get("id")).with(owner(1))).andExpect(status().isOk()).andExpect(jsonPath("$.result.receipts.length()").value(2)).andExpect(jsonPath("$.leaseToken").doesNotExist());
    assertThat(jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,job.get("id"))).doesNotContain("한글","credential","leaseToken");
  }
  @Test void requestRetryReturnsSameJobWithoutExtendingDeadline() throws Exception {
    var input=createInput();var first=body(web("",input).andExpect(status().isOk()));var second=body(web("",input).andExpect(status().isOk()));assertThat(second).isEqualTo(first);
    var other=pc.begin("다른 PC","different");pc.approve(1,(String)other.get("connectionCode"));input.put("deviceId",other.get("deviceId"));web("",input).andExpect(status().isConflict());
    web("",createInput()).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_DEVICE_BUSY"));
  }
  @Test void memberDeviceAndCsrfBoundariesApplyToJobs() throws Exception {
    var input=createInput();mvc.perform(post("/api/v1/automation-input/jobs").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isForbidden());
    input.put("expectedOwnerId","2");web("",input).andExpect(status().isConflict());var job=claimed();
    mvc.perform(get("/api/v1/automation-input/jobs/"+job.get("id")).with(owner(2))).andExpect(status().isNotFound());
    var other=pc.begin("다른 PC","other");pc.approve(1,(String)other.get("connectionCode"));agent(other,"jobs/"+job.get("id")+"/heartbeat",lease(job)).andExpect(status().isForbidden());
    agent(device,"jobs/"+job.get("id")+"/heartbeat",Map.of("leaseToken","a".repeat(64))).andExpect(status().isConflict());
  }
  @Test void losingBeginResponseNeverMakesWritingClaimableAgain() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());begin(job).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_JOB_ALREADY_STARTED_OR_STOPPED"));
    agent(device,"jobs/claim",Map.of()).andExpect(status().isOk()).andExpect(jsonPath("$.job").isEmpty());
    jdbc.update("UPDATE automation_input_job SET lease_until=? WHERE id=?",Timestamp.from(Instant.now().minusSeconds(1)),job.get("id"));
    agent(device,"jobs/claim",Map.of()).andExpect(status().isOk()).andExpect(jsonPath("$.job").isEmpty());
    mvc.perform(get("/api/v1/automation-input/jobs/"+job.get("id")).with(owner(1))).andExpect(jsonPath("$.state").value("needs_review")).andExpect(jsonPath("$.errorCode").value("PC_INPUT_INTERRUPTED"));
    assertThat(jdbc.queryForObject("SELECT state FROM automation_input_approval WHERE id=?",String.class,grant.get("id"))).isEqualTo("revoked");
  }
  @Test void cancellationBeforeInputAndDuringInputDiffer() throws Exception {
    var job=claimed();mvc.perform(delete("/api/v1/automation-input/jobs/"+job.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(jsonPath("$.state").value("cancelled"));
    job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());
    mvc.perform(delete("/api/v1/automation-input/jobs/"+job.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(jsonPath("$.state").value("needs_review"));
    agent(device,"jobs/"+job.get("id")+"/result",receiptInput(job,grant)).andExpect(status().isConflict());
  }
  @Test void finishedJobCanBeClosedAsSubmittedOrWithdrawnButRunningJobCannot() throws Exception {
    // 실행 중인 작업은 닫지 못한다. 먼저 취소해야 한다.
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());
    web("/"+job.get("id")+"/close",Map.of("expectedOwnerId","1","outcome","submitted")).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_JOB_STILL_RUNNING"));
    mvc.perform(delete("/api/v1/automation-input/jobs/"+job.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(jsonPath("$.state").value("needs_review"));
    // 끝난 작업은 사용자가 지원 완료로 표시할 수 있고, 한 번 닫은 작업은 다시 바뀌지 않는다.
    web("/"+job.get("id")+"/close",Map.of("expectedOwnerId","1","outcome","submitted")).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("submitted")).andExpect(jsonPath("$.errorCode").doesNotExist());
    web("/"+job.get("id")+"/close",Map.of("expectedOwnerId","1","outcome","withdrawn")).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("submitted"));
    // 그만두기는 취소 상태가 된다. 정해지지 않은 결과 값과 다른 계정은 거절한다.
    var other=claimed();var otherGrant=ready(other);start(other,otherGrant);begin(other).andExpect(status().isOk());
    mvc.perform(delete("/api/v1/automation-input/jobs/"+other.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(jsonPath("$.state").value("needs_review"));
    web("/"+other.get("id")+"/close",Map.of("expectedOwnerId","1","outcome","done")).andExpect(status().isBadRequest());
    web("/"+other.get("id")+"/close",Map.of("expectedOwnerId","2","outcome","withdrawn")).andExpect(status().isConflict());
    web("/"+other.get("id")+"/close",Map.of("expectedOwnerId","1","outcome","withdrawn")).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("cancelled"));
  }
  @Test void anotherObservationAndRevokedApprovalCannotStartJob() throws Exception {
    var job=claimed();var grant=ready(job);var other=grantInput(observe());approve(other,1).andExpect(status().isOk());
    web("/"+job.get("id")+"/start",Map.of("expectedOwnerId","1","approvalId",other.get("id"))).andExpect(status().isUnprocessableContent());
    jdbc.update("UPDATE automation_input_approval SET state='revoked' WHERE id=?",grant.get("id"));web("/"+job.get("id")+"/start",Map.of("expectedOwnerId","1","approvalId",grant.get("id"))).andExpect(status().isConflict());
  }
  @Test void receiptsCannotInventExtraFieldsOrClaimPersistence() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());String route="jobs/"+job.get("id")+"/result";
    var result=receiptInput(job,grant);var receipt=new HashMap<>(((List<Map<String,Object>>)result.get("receipts")).getFirst());receipt.put("persisted",true);result.put("receipts",List.of(receipt));agent(device,route,result).andExpect(status().isBadRequest());
    receipt.put("persisted",false);agent(device,route,result).andExpect(status().isUnprocessableContent());
    receipt.put("fieldRef","unapproved");agent(device,route,result).andExpect(status().isUnprocessableContent());
  }
  @Test void receiptCannotClaimSuccessWithDifferentMaterialHashes() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());String route="jobs/"+job.get("id")+"/result";
    var result=receiptInput(job,grant);var originals=(List<Map<String,Object>>)result.get("receipts");
    for(int i=0;i<originals.size();i++) {
      var rows=new ArrayList<>(originals);var changed=new HashMap<>(rows.get(i));changed.put("sha256","f".repeat(64));rows.set(i,changed);result.put("receipts",rows);
      agent(device,route,result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_JOB_RECEIPT_HASH_MISMATCH"));
      assertThat(jdbc.queryForObject("SELECT result_hash FROM automation_input_job WHERE id=?",String.class,job.get("id"))).isNull();
    }
    result.put("receipts",originals);agent(device,route,result).andExpect(status().isOk());
  }
  @Test void receiptRejectsMaterialEditedAfterLastInput() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());var result=receiptInput(job,grant);
    jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);
    agent(device,"jobs/"+job.get("id")+"/result",result).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
    assertThat(jdbc.queryForObject("SELECT state FROM automation_input_job WHERE id=?",String.class,job.get("id"))).isEqualTo("applying");
  }
  @Test void receiptRejectsChangedPostingButAcceptedReceiptRemainsHistorical() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());var result=receiptInput(job,grant);String route="jobs/"+job.get("id")+"/result";
    var original=gateway.materialTarget("p","j");var changed=new HashMap<>(original);changed.put("applicationUrl","https://careers.example.com/changed");
    when(gateway.materialTarget("p","j")).thenReturn(changed);
    agent(device,route,result).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SOURCE_POSITION_CHANGED"));
    when(gateway.materialTarget("p","j")).thenReturn(original);agent(device,route,result).andExpect(status().isOk());
    jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);
    when(gateway.materialTarget("p","j")).thenThrow(new IllegalStateException("accepted receipt must not need current posting"));
    agent(device,route,result).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("input_verified"));
  }
  @Test void completedReceiptRetryDoesNotAllowDifferentResultOrSecondBegin() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());var result=receiptInput(job,grant);String route="jobs/"+job.get("id")+"/result";
    agent(device,route,result).andExpect(status().isOk());begin(job).andExpect(status().isConflict());
    var rows=new ArrayList<>((List<Map<String,Object>>)result.get("receipts"));var receipt=new HashMap<>(rows.getFirst());receipt.put("sha256","d".repeat(64));rows.set(0,receipt);result.put("receipts",rows);agent(device,route,result).andExpect(status().isConflict());
  }
  @Test void deviceDeletionCascadesJobsAndApprovals() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);jdbc.update("DELETE FROM pc_question_device WHERE device_id=?",device.get("deviceId"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job",Integer.class)).isZero();
  }
  @Test void olderActiveJobRemainsVisibleBeforeTwentyNewerTerminalRecords() throws Exception {
    var job=queued();jdbc.update("UPDATE automation_input_job SET created_at=? WHERE id=?",Timestamp.from(Instant.now().minusSeconds(300)),job.get("id"));
    for(int i=0;i<22;i++)jdbc.update("INSERT INTO automation_input_job(id,member_id,device_id,request_hash,posting_id,position_id,target_json,target_hash,state,created_at,updated_at,expires_at) SELECT ?,member_id,device_id,request_hash,posting_id,position_id,target_json,target_hash,'cancelled',CURRENT_TIMESTAMP,updated_at,expires_at FROM automation_input_job WHERE id=?",UUID.randomUUID().toString(),job.get("id"));
    mvc.perform(get("/api/v1/automation-input/jobs").with(owner(1))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(20)).andExpect(jsonPath("$[0].id").value(job.get("id")));
  }
  @Test void conditionalRoundKeepsPartialHistoryAndRequiresFreshApproval() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());var oldJob=new HashMap<>(job);
    var obs=body(agent(device,"observations",nextObservationInput(job)).andExpect(status().isOk()));
    var request=reviewInput(job,grant,obs);var receipts=(List<Map<String,Object>>)request.get("receipts");request.put("receipts",List.of(receipts.getFirst()));
    String route="jobs/"+job.get("id")+"/reobserve";
    agent(device,route,request).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("awaiting_approval")).andExpect(jsonPath("$.approvalId").isEmpty())
        .andExpect(jsonPath("$.rounds[0].result.receipts.length()").value(1)).andExpect(jsonPath("$.rounds[0].nextObservationId").value(obs.get("id")));
    agent(device,route,request).andExpect(status().isOk());
    var conflict=new HashMap<>(request);conflict.put("receipts",List.of());agent(device,route,conflict).andExpect(status().isConflict());
    assertThat(jdbc.queryForObject("SELECT state FROM automation_input_approval WHERE id=?",String.class,grant.get("id"))).isEqualTo("revoked");
    agent(device,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"question_1")).andExpect(status().isConflict());
    var next=grantInput(obs);approve(next,1).andExpect(status().isOk());job.put("observationId",obs.get("id"));start(job,next);
    begin(oldJob).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_JOB_APPROVAL_CHANGED"));
    begin(job).andExpect(status().isOk());begin(job).andExpect(status().isConflict());
    agent(device,"jobs/"+job.get("id")+"/result",receiptInput(oldJob,grant)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_JOB_APPROVAL_CHANGED"));
    agent(device,"jobs/"+job.get("id")+"/result",receiptInput(job,next)).andExpect(status().isOk()).andExpect(jsonPath("$.rounds.length()").value(2)).andExpect(jsonPath("$.rounds[1].state").value("verified"));
    jdbc.update("DELETE FROM pc_question_device WHERE device_id=?",device.get("deviceId"));assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_round",Integer.class)).isZero();
  }
  @Test void nextPageRequiresApprovedControlCompleteReceiptsAndSameSiteSession() throws Exception {
    var job=claimed();var input=observationInput();input.put("controls",List.of(Map.of("ref","next0","action","NEXT","label","다음")));
    var obs=body(agent(device,"observations",input).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk());
    job.put("observationId",obs.get("id"));var grant=grantInput(obs);grant.put("navigationRef","next0");approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());
    var nextInput=nextObservationInput(job);nextInput.put("pageUrl","https://careers.example.com/apply/step3");
    var next=body(agent(device,"observations",nextInput).andExpect(status().isOk()));var request=reviewInput(job,grant,next);String route="jobs/"+job.get("id")+"/reobserve";
    agent(device,route,request).andExpect(status().isUnprocessableContent());
    request.put("transitionKind","NEXT");agent(device,route,request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_JOB_NAVIGATION_NOT_APPROVED"));
    request.put("navigationRef","next0");var all=request.get("receipts");request.put("receipts",List.of());agent(device,route,request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_JOB_RECEIPTS_MISMATCH"));
    request.put("receipts",all);
    nextInput.put("id",UUID.randomUUID().toString());nextInput.put("siteSessionId",UUID.randomUUID().toString());
    var other=body(agent(device,"observations",nextInput).andExpect(status().isOk()));request.put("observationId",other.get("id"));
    agent(device,route,request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_JOB_REOBSERVATION_MISMATCH"));
    request.put("observationId",next.get("id"));
    agent(device,route,request).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("awaiting_approval")).andExpect(jsonPath("$.rounds[0].result.transitionKind").value("NEXT"));
    agent(device,route,request).andExpect(status().isOk());
    request.put("transitionKind","CONDITIONAL");request.remove("navigationRef");agent(device,route,request).andExpect(status().isConflict());
  }
  @Test void repeatedRowRequiresExactApprovalSamePageScopeAndCompleteReceipts() throws Exception {
    var job=claimed();var input=observationInput();
    input.put("controls",List.of(Map.of("ref","addSchool","action","ADD_ROW","label","학력 추가"),
        Map.of("ref","addWork","action","ADD_ROW","label","경력 추가"),Map.of("ref","next0","action","NEXT","label","다음")));
    var obs=body(agent(device,"observations",input).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk());
    job.put("observationId",obs.get("id"));var grant=grantInput(obs);grant.put("navigationRef","addSchool");
    approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());
    var nextInput=nextObservationInput(job);
    var field=new HashMap<>(((List<Map<String,Object>>)nextInput.get("fields")).getFirst());field.put("label","학력 2\n학교명");
    nextInput.put("fields",List.of(field));
    var next=body(agent(device,"observations",nextInput).andExpect(status().isOk()));var request=reviewInput(job,grant,next);
    request.put("transitionKind","ADD_ROW");request.put("navigationRef","addWork");String route="jobs/"+job.get("id")+"/reobserve";
    agent(device,route,request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_JOB_NAVIGATION_NOT_APPROVED"));
    request.put("navigationRef","addSchool");var receipts=request.get("receipts");request.put("receipts",List.of());
    agent(device,route,request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_JOB_RECEIPTS_MISMATCH"));request.put("receipts",receipts);
    nextInput.put("id",UUID.randomUUID().toString());field.put("label","경력 2\n회사명");
    var other=body(agent(device,"observations",nextInput).andExpect(status().isOk()));request.put("observationId",other.get("id"));
    agent(device,route,request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_JOB_ROW_SCOPE_MISMATCH"));
    nextInput.put("id",UUID.randomUUID().toString());field.put("label","학력 2\n학교명");nextInput.put("pageUrl","https://careers.example.com/another");
    other=body(agent(device,"observations",nextInput).andExpect(status().isOk()));request.put("observationId",other.get("id"));
    agent(device,route,request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_JOB_REOBSERVATION_MISMATCH"));
    request.put("observationId",next.get("id"));
    agent(device,route,request).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("awaiting_approval"))
        .andExpect(jsonPath("$.rounds[0].result.transitionKind").value("ADD_ROW"));
    agent(device,route,request).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT state FROM automation_input_approval WHERE id=?",String.class,grant.get("id"))).isEqualTo("revoked");
  }
  @Test void repeatControlLabelCannotClaimAnotherActionOrSubmit() throws Exception {
    for(var control:List.of(Map.of("ref","a","action","ADD_ROW","label","제출 추가"),
        Map.of("ref","a","action","NEXT","label","학력 추가"),Map.of("ref","a","action","ADD_ROW","label","다음"))) {
      var input=observationInput();input.put("controls",List.of(control));agent(device,"observations",input).andExpect(status().isBadRequest());
    }
  }
  @Test void academicRepeatControlsDistinguishUniversityAndGraduateScope() throws Exception {
    var input=observationInput();input.put("controls",List.of(Map.of("ref","university","action","ADD_ROW","label","학력 대학교 추가"),Map.of("ref","graduate","action","ADD_ROW","label","학력 대학원 추가")));
    agent(device,"observations",input).andExpect(status().isOk()).andExpect(jsonPath("$.observation.controls[0].label").value("학력 대학교 추가"));
    input.put("id",UUID.randomUUID().toString());input.put("controls",List.of(Map.of("ref","x","action","ADD_ROW","label","학력 제출 추가")));
    agent(device,"observations",input).andExpect(status().isBadRequest());
  }
  @Test void addOnlyApprovalRechecksAuthorityWithoutRewritingExistingFields() throws Exception {
    var job=claimed();var input=observationInput();input.put("controls",List.of(Map.of("ref","addSchool","action","ADD_ROW","label","학력 추가"),Map.of("ref","next0","action","NEXT","label","다음")));
    var obs=body(agent(device,"observations",input).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/observed",Map.of("leaseToken",job.get("leaseToken"),"observationId",obs.get("id"))).andExpect(status().isOk());job.put("observationId",obs.get("id"));
    var grant=grantInput(obs);grant.put("bindings",List.of());grant.put("navigationRef","next0");approve(grant,1).andExpect(status().isUnprocessableContent());
    grant.put("navigationRef","addSchool");approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());
    var resolve=Map.of("observationHash",obs.get("observationHash"),"pageRevision",input.get("pageRevision"),"siteSessionId",input.get("siteSessionId"),"fieldRef","addSchool");
    agent(device,"approvals/"+grant.get("id")+"/resolve",resolve).andExpect(status().isOk()).andExpect(jsonPath("$.action").value("ADD_ROW")).andExpect(jsonPath("$.submissionAuthorized").value(false));
    var ni=nextObservationInput(job);var field=new HashMap<>(((List<Map<String,Object>>)ni.get("fields")).getFirst());field.put("label","학력 2\n학교명");ni.put("fields",List.of(field));
    var next=body(agent(device,"observations",ni).andExpect(status().isOk()));var request=reviewInput(job,grant,next);request.put("receipts",List.of());request.put("transitionKind","ADD_ROW");request.put("navigationRef","addSchool");
    agent(device,"jobs/"+job.get("id")+"/reobserve",request).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("awaiting_approval"));
    agent(device,"approvals/"+grant.get("id")+"/resolve",resolve).andExpect(status().isConflict());
  }
  @Test void reobservationRejectsDifferentSessionPageDeviceAndUnchangedRevision() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());
    for(String mode:List.of("session","url","revision","device")) {
      var input=nextObservationInput(job);var other=device;
      if(mode.equals("session"))input.put("siteSessionId",UUID.randomUUID().toString());
      if(mode.equals("url"))input.put("pageUrl","https://careers.example.com/other");
      if(mode.equals("revision"))input.put("pageRevision","b".repeat(64));
      if(mode.equals("device")){other=pc.begin("다른 PC","other");pc.approve(1,(String)other.get("connectionCode"));}
      var obs=body(agent(other,"observations",input).andExpect(status().isOk()));
      agent(device,"jobs/"+job.get("id")+"/reobserve",reviewInput(job,grant,obs)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_JOB_REOBSERVATION_MISMATCH"));
    }
  }
  @Test void reobservationChecksPartialHashCancellationAndRoundLimit() throws Exception {
    var job=claimed();var grant=ready(job);start(job,grant);begin(job).andExpect(status().isOk());
    for(int round=1;round<=10;round++) {
      var obs=body(agent(device,"observations",nextObservationInput(job)).andExpect(status().isOk()));var request=reviewInput(job,grant,obs);
      String route="jobs/"+job.get("id")+"/reobserve";
      if(round==1){var invalid=new HashMap<>(request);var r=new HashMap<>(((List<Map<String,Object>>)request.get("receipts")).getFirst());r.put("sha256","f".repeat(64));invalid.put("receipts",List.of(r));agent(device,route,invalid).andExpect(status().isUnprocessableContent());}
      if(round==10){agent(device,route,request).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_JOB_ROUND_LIMIT"));break;}
      agent(device,route,request).andExpect(status().isOk());job.put("observationId",obs.get("id"));grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());start(job,grant);begin(job).andExpect(status().isOk());
    }
    mvc.perform(delete("/api/v1/automation-input/jobs/"+job.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isOk());
    var obs=body(agent(device,"observations",nextObservationInput(job)).andExpect(status().isOk()));
    agent(device,"jobs/"+job.get("id")+"/reobserve",reviewInput(job,grant,obs)).andExpect(status().isConflict());
  }
  ResultActions revokeDevice() throws Exception {
    return mvc.perform(post("/api/v1/pc-question-devices/"+device.get("deviceId")+"/revoke").with(owner(1)).with(csrf()));
  }
  String jobEnd(Map<String,Object> job) {
    return jdbc.queryForObject("SELECT CONCAT(state,'/',COALESCE(error_code,'')) FROM automation_input_job WHERE id=?",String.class,job.get("id"));
  }
  @Test void revokingDeviceEndsOnlyItsUnfinishedJobs() throws Exception {
    // 한 PC에는 진행 중인 작업이 하나뿐이라, 앞 작업의 상태를 잠시 바꿔 두고 다음 작업을 만든다.
    var verified=queued();jdbc.update("UPDATE automation_input_job SET state='input_verified' WHERE id=?",verified.get("id"));
    var closed=queued();jdbc.update("UPDATE automation_input_job SET state='cancelled' WHERE id=?",closed.get("id"));
    var waiting=queued();jdbc.update("UPDATE automation_input_job SET state='expired' WHERE id=?",waiting.get("id"));
    var writing=claimed();var grant=ready(writing);start(writing,grant);begin(writing).andExpect(status().isOk());
    jdbc.update("UPDATE automation_input_job SET state='queued' WHERE id=?",waiting.get("id"));
    var other=pc.begin("다른 PC","revoke-other");pc.approve(1,(String)other.get("connectionCode"));
    var otherInput=createInput();otherInput.put("deviceId",other.get("deviceId"));var kept=body(web("",otherInput).andExpect(status().isOk()));
    revokeDevice().andExpect(status().isOk());
    // 받지 않은 작업은 만료, 쓰는 중이던 작업은 입력 여부를 알 수 없어 확인 필요가 되고 입력 승인도 철회된다.
    assertThat(jobEnd(waiting)).isEqualTo("expired/PC_DEVICE_REVOKED");
    assertThat(jobEnd(writing)).isEqualTo("needs_review/PC_DEVICE_REVOKED");
    assertThat(jdbc.queryForObject("SELECT state FROM automation_input_approval WHERE id=?",String.class,grant.get("id"))).isEqualTo("revoked");
    // 이미 끝난 작업과 다른 PC의 작업은 그대로다.
    assertThat(jobEnd(verified)).isEqualTo("input_verified/");assertThat(jobEnd(closed)).isEqualTo("cancelled/");assertThat(jobEnd(kept)).isEqualTo("queued/");
    mvc.perform(get("/api/v1/automation-input/jobs/"+waiting.get("id")).with(owner(1))).andExpect(status().isOk())
        .andExpect(jsonPath("$.state").value("expired")).andExpect(jsonPath("$.errorCode").value("PC_DEVICE_REVOKED"));
    // 해제된 PC가 그 작업으로 보내는 요청은 인증 실패로 끝난다.
    agent(device,"jobs/claim",Map.of()).andExpect(status().isUnauthorized());
    agent(device,"jobs/"+writing.get("id")+"/heartbeat",lease(writing)).andExpect(status().isUnauthorized());
    agent(device,"jobs/"+writing.get("id")+"/result",receiptInput(writing,grant)).andExpect(status().isUnauthorized());
    agent(other,"jobs/claim",Map.of()).andExpect(status().isOk()).andExpect(jsonPath("$.job.id").value(kept.get("id")));
    // 다시 해제해도 결과는 같다.
    pc.revoke(1,(String)device.get("deviceId"));assertThat(jobEnd(writing)).isEqualTo("needs_review/PC_DEVICE_REVOKED");
  }
}
