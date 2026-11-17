package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;

/** 기존 관찰 계약 회귀도 동일하게 수행한다. 합성 자료만 사용한다. */
@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:pcquestions;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1","FORM_WORKSPACE_ENABLED=true"})
class PcQuestionIntegrationTest extends LocalQuestionIntegrationTest {
  @Autowired PcQuestionService pc;
  @Override @BeforeEach void setup(){
    super.setup();
    jdbc.execute("CREATE TABLE IF NOT EXISTS pc_question_device(device_id CHAR(36) PRIMARY KEY,member_id BIGINT,label VARCHAR(64),secret_hash CHAR(64) UNIQUE,code_hash CHAR(64) UNIQUE,source_hash CHAR(64),state VARCHAR(16),pairing_expires_at TIMESTAMP,expires_at TIMESTAMP,last_seen_at TIMESTAMP,created_at TIMESTAMP)");
    jdbc.execute("CREATE TABLE IF NOT EXISTS pc_question_job(job_id CHAR(36) PRIMARY KEY,device_id CHAR(36),application_id CHAR(36),request_id CHAR(36) UNIQUE,application_url VARCHAR(2048),adapter_id VARCHAR(40),include_authenticated BOOLEAN,state VARCHAR(24),generation INT DEFAULT 0,lease_hash CHAR(64),lease_expires_at TIMESTAMP,event_seq BIGINT DEFAULT 0,result_hash CHAR(64),error_code VARCHAR(64),expires_at TIMESTAMP,created_at TIMESTAMP,updated_at TIMESTAMP)");
    PcDeviceWorkTables.ensure(jdbc);
    jdbc.update("DELETE FROM pc_question_job");jdbc.update("DELETE FROM pc_question_device");
  }
  Map<String,Object> paired(){var d=pc.begin("합성 PC","127.0.0.1");pc.approve(1,(String)d.get("connectionCode"));return d;}
  String id(Map<String,Object>d){return (String)d.get("deviceId");}
  String token(Map<String,Object>d){return (String)d.get("credential");}
  Map<String,Object> claim(Map<String,Object>d){return (Map<String,Object>)pc.claim(id(d),token(d)).get("job");}
  String job(Map<String,Object>j){return (String)j.get("jobId");}
  long gen(Map<String,Object>j){return ((Number)j.get("generation")).longValue();}
  String lease(Map<String,Object>j){return (String)j.get("leaseToken");}
  @Test void pairingRequiresOwnerApprovalAndSeparatesAgentCredentials()throws Exception{
    var d=pc.begin("합성 PC","127.0.0.1");assertThat(pc.status(id(d),token(d)).get("state")).isEqualTo("pending");
    assertThatThrownBy(()->claim(d)).hasMessage("PC_DEVICE_REVOKED_OR_EXPIRED");
    mvc.perform(post("/api/v1/pc-question-devices/approve").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(FormWorkspaceService.json(Map.of("connectionCode",d.get("connectionCode")))))
      .andExpect(status().isForbidden());
    pc.approve(1,(String)d.get("connectionCode"));assertThat(pc.status(id(d),token(d)).get("ownerId")).isEqualTo("1");
    mvc.perform(post("/api/v1/pc-question-agent/devices/"+id(d)+"/claim").with(owner(1))).andExpect(status().isUnauthorized());
    mvc.perform(post("/api/v1/pc-question-agent/devices/"+id(d)+"/claim").header("Authorization","Bearer "+token(d))).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT secret_hash FROM pc_question_device WHERE device_id=?",String.class,id(d))).isNotEqualTo(token(d));
    assertThat(FormWorkspaceService.json(pc.list(1))).doesNotContain(token(d));
  }
  @Test void ownerRenamesOwnDeviceOnly(){
    var d=paired();
    assertThat(pc.rename(1,id(d),"  집 데스크톱 ").get("label")).isEqualTo("집 데스크톱");
    assertThat(pc.list(1)).extracting(row->row.get("label")).containsExactly("집 데스크톱");
    // 다른 계정의 PC, 빈 이름, 너무 긴 이름, 제어 문자는 받지 않는다.
    assertThatThrownBy(()->pc.rename(2,id(d),"남의 PC")).hasMessage("PC_DEVICE_NOT_FOUND");
    assertThatThrownBy(()->pc.rename(1,id(d),"   ")).hasMessage("PC_DEVICE_LABEL_INVALID");
    assertThatThrownBy(()->pc.rename(1,id(d),"가".repeat(65))).hasMessage("PC_DEVICE_LABEL_INVALID");
    assertThatThrownBy(()->pc.rename(1,id(d),"줄\n바꿈")).hasMessage("PC_DEVICE_LABEL_INVALID");
    assertThat(pc.list(1)).extracting(row->row.get("label")).containsExactly("집 데스크톱");
    // 연결을 해제한 PC는 이름을 바꿀 수 없다.
    pc.revoke(1,id(d));assertThatThrownBy(()->pc.rename(1,id(d),"다시")).hasMessage("PC_DEVICE_NOT_FOUND");
  }
  @Test void crossOwnerDeviceAndWorkAreHidden(){
    var d=paired();String app=app();assertThat(pc.list(2)).isEmpty();
    assertThatThrownBy(()->pc.enqueue(2,app,id(d),false)).hasMessage("PC_DEVICE_NOT_FOUND");
    assertThatThrownBy(()->pc.revoke(2,id(d))).hasMessage("PC_DEVICE_NOT_FOUND");
    var queued=pc.enqueue(1,app,id(d),true);
    assertThatThrownBy(()->pc.view(2,app,job(queued))).hasMessage("FORM_WORKSPACE_NOT_FOUND");
  }
  @Test void leaseGenerationEventsAndReplayPreserveOneResult(){
    var d=paired();String app=app();pc.enqueue(1,app,id(d),true);var first=claim(d);
    pc.event(id(d),token(d),job(first),gen(first),lease(first),2,"waiting_auth",null);
    assertThat(pc.event(id(d),token(d),job(first),gen(first),lease(first),1,"running",null).get("state")).isEqualTo("waiting_auth");
    assertThat(claim(d)).isEmpty();
    jdbc.update("UPDATE pc_question_job SET lease_expires_at=? WHERE job_id=?",Timestamp.from(Instant.now().minusSeconds(1)),job(first));
    var second=claim(d);assertThat(gen(second)).isEqualTo(2);
    byte[] result=bytes(result((String)second.get("requestId")));
    assertThatThrownBy(()->pc.complete(id(d),token(d),job(first),gen(first),lease(first),result)).hasMessage("PC_LEASE_LOST");
    assertThat(pc.complete(id(d),token(d),job(second),gen(second),lease(second),result).get("stored")).isEqualTo(true);
    assertThat(pc.complete(id(d),token(d),job(second),gen(second),lease(second),result).get("replayed")).isEqualTo(true);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isEqualTo(1);
    assertThatThrownBy(()->pc.complete(id(d),token(d),job(second),gen(second),lease(second),"{}".getBytes())).hasMessage("PC_RESULT_CONFLICT");
    assertThat(pc.view(1,app,job(second)).get("state")).isEqualTo("succeeded");
  }
  @Test void cancelRevokeAndReplacementRejectOldWork(){
    var d=paired();String app=app();pc.enqueue(1,app,id(d),true);var first=claim(d);
    pc.cancel(1,app,job(first));assertThatThrownBy(()->pc.event(id(d),token(d),job(first),gen(first),lease(first),1,"running",null)).hasMessage("PC_LEASE_LOST");
    pc.enqueue(1,app,id(d),true);var second=claim(d);pc.enqueue(1,app,id(d),true,true);
    assertThat(pc.view(1,app,job(second)).get("state")).isEqualTo("cancelled");
    pc.revoke(1,id(d));assertThatThrownBy(()->claim(d)).hasMessage("PC_DEVICE_REVOKED_OR_EXPIRED");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_job WHERE state='cancelled'",Integer.class)).isEqualTo(3);
  }
  @Test void offlineQueueExpiresAndPairingCannotBeReused(){
    var d=paired();String app=app();var q=pc.enqueue(1,app,id(d),false);
    jdbc.update("UPDATE pc_question_job SET expires_at=? WHERE job_id=?",Timestamp.from(Instant.now().minusSeconds(1)),job(q));
    assertThat(claim(d)).isEmpty();assertThat(pc.view(1,app,job(q)).get("state")).isEqualTo("expired");
    assertThatThrownBy(()->pc.approve(2,(String)d.get("connectionCode"))).hasMessage("PC_CONNECTION_CODE_INVALID");
    jdbc.update("UPDATE pc_question_device SET expires_at=? WHERE device_id=?",Timestamp.from(Instant.now().minusSeconds(1)),id(d));
    assertThatThrownBy(()->pc.status(id(d),token(d))).hasMessage("PC_DEVICE_REVOKED_OR_EXPIRED");
  }
  @Test void pairingRateLimitAndInvalidEventsAreRejected(){
    var d=paired();for(int i=0;i<4;i++)pc.begin("합성 PC","127.0.0.1");
    assertThatThrownBy(()->pc.begin("합성 PC","127.0.0.1")).hasMessage("PC_PAIRING_RATE_LIMITED");
    String app=app();pc.enqueue(1,app,id(d),false);var j=claim(d);
    assertThatThrownBy(()->pc.event(id(d),token(d),job(j),gen(j),lease(j),1,"submitted",null)).hasMessage("PC_EVENT_INVALID");
    assertThatThrownBy(()->pc.event(id(d),token(d),job(j),gen(j),lease(j),1,"failed","PRIVATE_ANSWER")).hasMessage("PC_EVENT_INVALID");
    assertThatThrownBy(()->pc.event(id(d),token(d),job(j),gen(j),lease(j),1,null,null)).hasMessage("PC_EVENT_INVALID");
  }
  @Test void latestRequestResumesAfterWebReloadAndPcCanRevokeItself()throws Exception{
    var d=paired();String app=app();
    mvc.perform(get("/api/v1/application-form-workspaces/"+app+"/pc-jobs/latest").with(owner(1))).andExpect(status().isOk()).andExpect(content().json("{}"));
    var queued=pc.enqueue(1,app,id(d),false);
    mvc.perform(get("/api/v1/application-form-workspaces/"+app+"/pc-jobs/latest").with(owner(1))).andExpect(status().isOk()).andExpect(jsonPath("$.jobId").value(job(queued)));
    mvc.perform(get("/api/v1/application-form-workspaces/"+app+"/pc-jobs/latest").with(owner(2))).andExpect(status().isNotFound());
    mvc.perform(post("/api/v1/pc-question-agent/devices/"+id(d)+"/revoke").header("Authorization","Bearer "+token(d))).andExpect(status().isOk());
    assertThat(pc.view(1,app,job(queued)).get("state")).isEqualTo("cancelled");
    assertThatThrownBy(()->pc.status(id(d),token(d))).hasMessage("PC_DEVICE_REVOKED_OR_EXPIRED");
  }
  @Test void oldBridgeAndPcRequestsDoNotDeadlock()throws Exception{
    var d=paired();String app=app();
    try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)){
      for(int n=0;n<8;n++){
        var start=new java.util.concurrent.CountDownLatch(1);
        var one=pool.submit(()->{start.await();try{service.request(1,app);}catch(FormWorkspaceService.Failure e){assertThat(e.code).isEqualTo("FORM_WORKSPACE_CHANGED");}return true;});
        var two=pool.submit(()->{start.await();pc.enqueue(1,app,id(d),false);return true;});
        start.countDown();assertThat(one.get(10,java.util.concurrent.TimeUnit.SECONDS)).isTrue();assertThat(two.get(10,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      }
    }
  }
  @Test void mysqlDatetimeAndH2TimestampHaveTheSameUtcExpiry(){
    var expected=Instant.parse("2026-10-27T06:00:01.123456Z");
    assertThat(PcQuestionService.instant(Map.of("expires_at",java.time.LocalDateTime.ofInstant(expected,java.time.ZoneOffset.UTC)),"expires_at")).isEqualTo(expected);
    assertThat(PcQuestionService.instant(Map.of("expires_at",Timestamp.from(expected)),"expires_at")).isEqualTo(expected);
  }
  @Test void duplicateClickAndParallelRetryKeepTheSameRunningCollection()throws Exception{
    var d=paired();String app=app();var queued=pc.enqueue(1,app,id(d),true);var running=claim(d);
    try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)){
      var a=pool.submit(()->pc.enqueue(1,app,id(d),true));
      var b=pool.submit(()->pc.enqueue(1,app,id(d),true));
      assertThat(job(a.get())).isEqualTo(job(queued));assertThat(job(b.get())).isEqualTo(job(queued));
    }
    assertThat(pc.view(1,app,job(running)).get("state")).isEqualTo("running");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_job",Integer.class)).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM local_question_request",Integer.class)).isEqualTo(1);
    assertThatThrownBy(()->pc.enqueue(1,app,id(d),false)).hasMessage("PC_QUESTION_ALREADY_RUNNING");
  }
  void completePreview(Map<String,Object>d,String app,boolean auth){
    pc.enqueue(1,app,id(d),auth);var j=claim(d);
    var value=auth?extended((String)j.get("requestId")):result((String)j.get("requestId"));
    pc.complete(id(d),token(d),job(j),gen(j),lease(j),bytes(value));
  }
  @Test void cachedQuestionsWorkWithoutPcAndDoNotCreateRequestsOrRevisions()throws Exception{
    var d=paired();String app=app();completePreview(d,app,true);
    var before=jdbc.queryForMap("SELECT * FROM form_workspace WHERE application_id=?",app);
    var saved=workspace.get(1,app).get("observation");
    mvc.perform(post("/api/v1/application-form-workspaces/"+app+"/pc-jobs").with(owner(1)).with(csrf())
        .contentType(MediaType.APPLICATION_JSON).content("{\"includeAuthenticated\":true}"))
      .andExpect(status().isOk()).andExpect(jsonPath("$.state").value("cached"));
    assertThat(pc.enqueue(1,app,null,false).get("state")).isEqualTo("cached");
    assertThat(workspace.get(1,app).get("observation")).isEqualTo(saved);
    assertThat(jdbc.queryForMap("SELECT * FROM form_workspace WHERE application_id=?",app)).isEqualTo(before);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_job",Integer.class)).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isEqualTo(1);
    assertThatThrownBy(()->pc.enqueue(2,app,null,false)).hasMessage("FORM_WORKSPACE_NOT_FOUND");
  }
  @Test void previewDoesNotSatisfyAuthenticatedMetadataAndRefreshPreservesHistory(){
    var d=paired();String app=app();completePreview(d,app,false);
    assertThatThrownBy(()->pc.enqueue(1,app,null,true)).hasMessage("PC_DEVICE_REQUIRED");
    var prior=workspace.get(1,app).get("observation");
    assertThat(pc.enqueue(1,app,id(d),false,true).get("state")).isEqualTo("queued");
    assertThat(workspace.get(1,app).get("observation")).isEqualTo(prior);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isEqualTo(1);
  }
  @Test void changedWorkspaceOrSourceCannotReuseOldQuestions(){
    var d=paired();String app=app();completePreview(d,app,false);
    jdbc.update("UPDATE form_workspace SET revision=revision+1 WHERE application_id=?",app);
    assertThatThrownBy(()->pc.enqueue(1,app,null,false)).hasMessage("PC_DEVICE_REQUIRED");
    org.mockito.Mockito.when(gateway.target(org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.anyString()))
      .thenReturn(Map.of("changed","target"));
    assertThatThrownBy(()->pc.enqueue(1,app,null,false)).hasMessage("SOURCE_POSITION_CHANGED");
  }
  @Test void expiredGetAndLatestAreReadOnlyAndPreserveTerminalStates()throws Exception{
    var d=paired();String app=app();var queued=pc.enqueue(1,app,id(d),false);String job=job(queued);
    jdbc.update("UPDATE pc_question_job SET expires_at=? WHERE job_id=?",Timestamp.from(Instant.now().minusSeconds(30)),job);
    String path="/api/v1/application-form-workspaces/"+app+"/pc-jobs/";
    for(String state:List.of("queued","running","waiting_auth","succeeded","failed","cancelled","expired")){
      jdbc.update("UPDATE pc_question_job SET state=?,error_code='SYNTHETIC_REASON' WHERE job_id=?",state,job);
      var beforeJob=jdbc.queryForMap("SELECT * FROM pc_question_job WHERE job_id=?",job);
      var beforeDevice=jdbc.queryForMap("SELECT * FROM pc_question_device WHERE device_id=?",id(d));
      var beforeWorkspace=jdbc.queryForMap("SELECT * FROM form_workspace WHERE application_id=?",app);
      boolean active=List.of("queued","running","waiting_auth").contains(state);
      for(String suffix:List.of(job,"latest"))mvc.perform(get(path+suffix).with(owner(1)))
        .andExpect(status().isOk()).andExpect(jsonPath("$.state").value(active?"expired":state))
        .andExpect(jsonPath("$.errorCode").value(active?"PC_JOB_EXPIRED":"SYNTHETIC_REASON"));
      mvc.perform(get(path+job).with(owner(2))).andExpect(status().isNotFound());
      assertThat(jdbc.queryForMap("SELECT * FROM pc_question_job WHERE job_id=?",job)).isEqualTo(beforeJob);
      assertThat(jdbc.queryForMap("SELECT * FROM pc_question_device WHERE device_id=?",id(d))).isEqualTo(beforeDevice);
      assertThat(jdbc.queryForMap("SELECT * FROM form_workspace WHERE application_id=?",app)).isEqualTo(beforeWorkspace);
    }
  }
  @Test void expiredReadProjectionCannotBeChangedToCancelledOrReclaimed(){
    var d=paired();String app=app();pc.enqueue(1,app,id(d),false);var running=claim(d);String old=job(running);
    jdbc.update("UPDATE pc_question_job SET expires_at=? WHERE job_id=?",Timestamp.from(Instant.now().minusSeconds(30)),old);
    assertThat(pc.view(1,app,old).get("state")).isEqualTo("expired");
    pc.cancel(1,app,old);
    assertThat(pc.view(1,app,old).get("state")).isEqualTo("expired");
    assertThatThrownBy(()->pc.event(id(d),token(d),old,gen(running),lease(running),1,"running",null)).hasMessage("PC_LEASE_LOST");
    var replacement=pc.enqueue(1,app,id(d),false);
    assertThat(replacement.get("state")).isEqualTo("queued");assertThat(job(replacement)).isNotEqualTo(old);
    assertThat(pc.view(1,app,old).get("state")).isEqualTo("expired");
    var claimed=claim(d);assertThat(job(claimed)).isEqualTo(job(replacement));
    assertThat(jdbc.queryForObject("SELECT state FROM pc_question_job WHERE job_id=?",String.class,old)).isEqualTo("expired");
    assertThat(jdbc.queryForObject("SELECT generation FROM pc_question_job WHERE job_id=?",Integer.class,old)).isEqualTo(1);
    pc.revoke(1,id(d));assertThat(pc.view(1,app,old).get("state")).isEqualTo("expired");
    assertThat(pc.view(1,app,job(claimed)).get("state")).isEqualTo("cancelled");
  }
  @Test void statusReadDoesNotWaitForAJobWriteLock()throws Exception{
    var d=paired();String app=app();var queued=pc.enqueue(1,app,id(d),false);String job=job(queued);
    jdbc.update("UPDATE pc_question_job SET expires_at=? WHERE job_id=?",Timestamp.from(Instant.now().minusSeconds(30)),job);
    var locked=new java.util.concurrent.CountDownLatch(1);var release=new java.util.concurrent.CountDownLatch(1);
    try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)){
      var writer=pool.submit(()->workspace.tx.executeWithoutResult(tx->{
        jdbc.queryForList("SELECT id FROM app_member WHERE id=1 FOR UPDATE");
        jdbc.queryForList("SELECT job_id FROM pc_question_job WHERE job_id=? FOR UPDATE",job);locked.countDown();
        try{if(!release.await(10,java.util.concurrent.TimeUnit.SECONDS))throw new AssertionError("TEST_RELEASE_TIMEOUT");}
        catch(InterruptedException error){Thread.currentThread().interrupt();throw new AssertionError(error);}
      }));
      try{
        assertThat(locked.await(5,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        var read=pool.submit(()->pc.latest(1,app));
        assertThat(read.get(3,java.util.concurrent.TimeUnit.SECONDS).get("state")).isEqualTo("expired");
      }finally{release.countDown();writer.get(5,java.util.concurrent.TimeUnit.SECONDS);}
    }
    assertThat(jdbc.queryForObject("SELECT state FROM pc_question_job WHERE job_id=?",String.class,job)).isEqualTo("queued");
  }
}
