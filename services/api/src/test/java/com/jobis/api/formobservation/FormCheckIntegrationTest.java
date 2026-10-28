package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jobis.api.auth.web.AuthenticatedMember;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:formcheck;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "FORM_CHECK_ENABLED=true", "FORM_OBSERVATION_TOKEN=synthetic-only-form-store-token-1234567890"})
@AutoConfigureMockMvc
class FormCheckIntegrationTest {
  static final String TOKEN="Bearer synthetic-only-form-store-token-1234567890";
  static final String URL="https://job-boards.greenhouse.io/synthetic/jobs/123";
  static final String PUBLIC="/api/v1/application-form-checks";
  static final String INTERNAL="/internal/application-form-observations/jobs";
  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired FormCheckService service;
  @Autowired MutableClock clock;
  Map<String,Object> observation;

  static class MutableClock extends Clock {
    volatile Instant now=Instant.parse("2026-10-26T04:00:00Z");
    public ZoneId getZone(){return ZoneOffset.UTC;}
    public Clock withZone(ZoneId zone){return this;}
    public Instant instant(){return now;}
    void advance(long seconds){now=now.plusSeconds(seconds);}
  }
  @TestConfiguration static class Config {
    @Bean @Primary MutableClock testClock(){return new MutableClock();}
  }
  @BeforeEach void setup() throws Exception {
    clock.now=Instant.parse("2026-10-26T04:00:00Z");
    jdbc.execute("CREATE TABLE IF NOT EXISTS application_form_observation(observation_id VARCHAR(64) PRIMARY KEY, source_key VARCHAR(200), form_revision VARCHAR(64), observed_at TIMESTAMP, payload CLOB, created_at TIMESTAMP)");
    jdbc.execute("CREATE TABLE IF NOT EXISTS application_form_check_job(job_id VARCHAR(64) PRIMARY KEY,source_key VARCHAR(200),application_url VARCHAR(300),state VARCHAR(20),attempts INT,lease_token VARCHAR(36),lease_until TIMESTAMP,started_at TIMESTAMP,available_at TIMESTAMP,observation_id VARCHAR(64),error_code VARCHAR(80),updated_at TIMESTAMP)");
    jdbc.execute("CREATE TABLE IF NOT EXISTS application_form_check_request(request_id VARCHAR(36) PRIMARY KEY,member_id BIGINT,job_id VARCHAR(64),purpose VARCHAR(20),requested_at TIMESTAMP,UNIQUE(member_id,job_id,purpose))");
    jdbc.update("DELETE FROM application_form_check_request");jdbc.update("DELETE FROM application_form_check_job");
    jdbc.update("DELETE FROM application_form_observation");jdbc.update("DELETE FROM app_member");
    for(long id: new long[]{1,2}) jdbc.update("""
        INSERT INTO app_member(id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at)
        VALUES(?,?,?,'USER','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
        """,id,id+"@example.com","검증"+id);
    try(var in=getClass().getResourceAsStream("/form-observation.synthetic.json")) {
      observation=FormObservationValidator.read(new String(in.readAllBytes(),StandardCharsets.UTF_8));
    }
  }
  RequestPostProcessor owner(long id){return authentication(new UsernamePasswordAuthenticationToken(
      new AuthenticatedMember(id,id+"@example.com","검증"+id,"USER"),null,List.of()));}
  String input(String url){return "{\"applicationUrl\":\""+url+"\",\"purpose\":\"check\"}";}
  byte[] payload(){
    observation.put("observed_at",clock.instant().toString()); observation.remove("observation_sha256");
    observation.put("observation_sha256",FormObservationValidator.hash(FormObservationValidator.canonical(observation)));
    return FormObservationValidator.canonical(observation).getBytes(StandardCharsets.UTF_8);
  }
  Map<String,Object> complete(Map<String,Object> claim){
    byte[] bytes=payload();return service.complete((String)claim.get("jobId"),(String)claim.get("leaseToken"),bytes,(String)observation.get("observation_sha256"));
  }
  @Test void sessionCsrfOwnershipAndUnsupportedTargets() throws Exception {
    mvc.perform(get(PUBLIC+"/"+UUID.randomUUID())).andExpect(status().isUnauthorized());
    mvc.perform(post(PUBLIC).with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(input(URL)))
        .andExpect(status().isForbidden());
    mvc.perform(post(PUBLIC).with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(input(URL)))
        .andExpect(status().isAccepted()).andExpect(jsonPath("$.status").value("queued"));
    var request=service.request(1,URL,"check");
    mvc.perform(get(PUBLIC+"/"+request.get("requestId")).with(owner(2))).andExpect(status().isNotFound());
    for(String url:List.of("https://127.0.0.1/x",URL+"?secret=x",URL+"#apply","https://job-boards.greenhouse.io.evil.test/a/jobs/1"))
      mvc.perform(post(PUBLIC).with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(input(url)))
          .andExpect(status().isUnprocessableEntity());
    mvc.perform(post(INTERNAL+"/claim")).andExpect(status().isUnauthorized());
  }
  @Test void sharedCollectionSeparateRequestsAtomicCompletionAndReplay() throws Exception {
    var a=service.request(1,URL,"check");var b=service.request(2,URL,"prepare_draft");
    assertThat(a.get("requestId")).isNotEqualTo(b.get("requestId"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_form_check_job",Integer.class)).isEqualTo(1);
    var claim=service.claim();assertThat(service.claim().get("status")).isEqualTo("idle");
    complete(claim);complete(claim);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_form_observation",Integer.class)).isEqualTo(1);
    mvc.perform(get(PUBLIC+"/"+b.get("requestId")).with(owner(2)))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ready"))
        .andExpect(jsonPath("$.draftingAuthorized").value(false)).andExpect(jsonPath("$.observation.questions[0].label").exists());
    assertThat(service.request(1,URL,"check").get("status")).isEqualTo("ready");
    clock.advance(301);
    assertThat(service.get(1,(String)a.get("requestId")).get("fresh")).isEqualTo(false);
    assertThat(service.request(1,URL,"check").get("status")).isEqualTo("queued");
  }
  @Test void lateWorkerCannotCompleteAfterLeaseRecovery() {
    service.request(1,URL,"check");var old=service.claim();clock.advance(181);var next=service.claim();
    assertThat(next.get("attempt")).isEqualTo(2);
    assertThatThrownBy(()->complete(old)).isInstanceOf(FormCheckService.Failure.class).hasMessage("FORM_CHECK_LEASE_EXPIRED");
    complete(next);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_form_observation",Integer.class)).isEqualTo(1);
  }
  @Test void expiredWorkersAreBoundedAndFailureHasCooldown() {
    var request=service.request(1,URL,"check");
    for(int i=0;i<3;i++){assertThat(service.claim().get("attempt")).isEqualTo(i+1);clock.advance(181);}
    assertThat(service.claim().get("status")).isEqualTo("idle");
    assertThat(service.get(1,(String)request.get("requestId")).get("errorCode")).isEqualTo("WORKER_RETRY_EXHAUSTED");
    assertThat(service.request(1,URL,"check").get("status")).isEqualTo("failed");
    clock.advance(61);assertThat(service.request(1,URL,"check").get("status")).isEqualTo("queued");
  }
  @Test void temporaryFailureRetriesButAuthFailureStops() {
    service.request(1,URL,"check");var c=service.claim();
    assertThat(service.fail((String)c.get("jobId"),(String)c.get("leaseToken"),"SOURCE_UNAVAILABLE").get("status")).isEqualTo("queued");
    assertThat(service.claim().get("status")).isEqualTo("idle");clock.advance(11);c=service.claim();
    assertThat(service.fail((String)c.get("jobId"),(String)c.get("leaseToken"),"SOURCE_AUTH_REQUIRED").get("status")).isEqualTo("failed");
  }
  @Test void invalidEvidenceAndWrongTargetDoNotStore() {
    service.request(1,URL,"check");var c=service.claim();
    assertThatThrownBy(()->service.complete((String)c.get("jobId"),(String)c.get("leaseToken"),"{}".getBytes(),"invalid"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_form_observation",Integer.class)).isZero();
    assertThat(jdbc.queryForObject("SELECT state FROM application_form_check_job",String.class)).isEqualTo("running");
    service.request(2,URL.replace("123","124"),"check");var other=service.claim();
    assertThatThrownBy(()->complete(other)).isInstanceOf(FormCheckService.Failure.class).hasMessage("FORM_CHECK_TARGET_MISMATCH");
  }
  @Test void concurrentRequestAndClaimEachRunOnce() throws Exception {
    try(var pool=Executors.newFixedThreadPool(8)) {
      var work=new ArrayList<Callable<String>>();
      for(int i=0;i<8;i++)work.add(()->(String)service.request(1,URL,"check").get("requestId"));
      Set<String> ids=new HashSet<>();for(var future:pool.invokeAll(work))ids.add(future.get());
      assertThat(ids).hasSize(1);
      var claims=new ArrayList<Callable<String>>();for(int i=0;i<8;i++)claims.add(()->(String)service.claim().get("status"));
      int claimed=0;for(var future:pool.invokeAll(claims))if(future.get().equals("claimed"))claimed++;
      assertThat(claimed).isEqualTo(1);
    }
  }
  @Test void perMemberNewTargetLimit() {
    for(int i=1;i<=10;i++)service.request(1,URL.replace("123",String.valueOf(i)),"check");
    assertThatThrownBy(()->service.request(1,URL,"check")).isInstanceOf(FormCheckService.Failure.class).hasMessage("FORM_CHECK_RATE_LIMITED");
    assertThat(service.request(2,URL,"check").get("status")).isEqualTo("queued");
  }

  @Test void tossNoticeAndActualFormShareOneJobAndPreserveObservationContract() throws Exception {
    String form="https://toss.im/career/apply/basic/123";
    var a=service.request(1,"https://toss.im/career/job-detail?job_id=123","check");
    var b=service.request(1,form,"check");
    assertThat(a.get("requestId")).isEqualTo(b.get("requestId"));
    assertThat(b.get("applicationUrl")).isEqualTo(form);
    assertThat(jdbc.queryForObject("SELECT source_key FROM application_form_check_job",String.class)).isEqualTo("toss:123");
    var claim=service.claim();
    observation.put("platform","toss"); observation.put("source_key","toss:123");
    observation.put("application_url",form);
    Map<String,Object> revision=new TreeMap<>();
    for(String k:List.of("contract_version","platform","source_key","application_url","scope","visibility",
        "coverage","status","unread_reasons","documents","questions")) revision.put(k,observation.get(k));
    observation.put("form_revision",FormObservationValidator.hash(FormObservationValidator.canonical(revision)));
    complete(claim);
    mvc.perform(get(PUBLIC+"/"+a.get("requestId")).with(owner(1)))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ready"))
        .andExpect(jsonPath("$.observation.platform").value("toss"))
        .andExpect(jsonPath("$.observation.no_questions_confirmed").value(false))
        .andExpect(jsonPath("$.observation.drafting_authorized").value(false));
    mvc.perform(get(PUBLIC+"/"+a.get("requestId")).with(owner(2))).andExpect(status().isNotFound());
  }

  @Test void tossTargetsRejectExtraParametersCredentialsAndUnknownBranches() {
    for(String url:List.of("https://toss.im.evil.test/career/apply/basic/123",
        "https://toss.im/career/job-detail?job_id=123&job_id=456",
        "https://toss.im/career/apply/basic/123#apply", "https://user@toss.im/career/apply/basic/123",
        "https://toss.im/career/apply/prospect/123", "https://toss.im/career/apply/basic/123\n"))
      assertThatThrownBy(()->service.request(1,url,"check")).isInstanceOf(FormCheckService.Failure.class)
          .hasMessage("FORM_PLATFORM_NOT_SUPPORTED");
  }

  @Test void unsupportedBranchFailureDoesNotRetryOrBecomeEmptySuccess() {
    var request=service.request(1,"https://toss.im/career/job-detail?job_id=123","check");
    var c=service.claim();
    assertThat(service.fail((String)c.get("jobId"),(String)c.get("leaseToken"),"APPLICATION_BRANCH_UNSUPPORTED")
        .get("status")).isEqualTo("failed");
    assertThat(service.get(1,(String)request.get("requestId")).get("observation")).isNull();
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_form_observation",Integer.class)).isZero();
  }
}
