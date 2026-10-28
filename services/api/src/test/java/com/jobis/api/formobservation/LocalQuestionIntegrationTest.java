package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jobis.api.auth.web.AuthenticatedMember;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:localquestions;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1","FORM_WORKSPACE_ENABLED=true"})
@AutoConfigureMockMvc
class LocalQuestionIntegrationTest {
  @Autowired MockMvc mvc;@Autowired JdbcTemplate jdbc;@Autowired FormWorkspaceService workspace;@Autowired LocalQuestionService service;
  @MockitoBean FormWorkspaceGateway gateway;
  final String url="https://careers.lg.com/apply/detail?id=123";
  @BeforeEach void setup(){
    jdbc.execute("CREATE TABLE IF NOT EXISTS form_workspace_target(target_id VARCHAR(64) PRIMARY KEY,posting_ref VARCHAR(64),source_posting VARCHAR(200),source_position VARCHAR(200),application_url VARCHAR(2048),title VARCHAR(1000),position_name VARCHAR(1000),created_at TIMESTAMP)");
    jdbc.execute("CREATE TABLE IF NOT EXISTS form_workspace(application_id VARCHAR(36) PRIMARY KEY,member_id BIGINT,target_id VARCHAR(64),session_id VARCHAR(36),revision BIGINT DEFAULT 0,state VARCHAR(30),observation_id VARCHAR(64),updated_at TIMESTAMP,created_at TIMESTAMP,UNIQUE(member_id,target_id))");
    jdbc.execute("CREATE TABLE IF NOT EXISTS private_form_observation(observation_id VARCHAR(64) PRIMARY KEY,application_id VARCHAR(36),binding_revision BIGINT,payload CLOB,created_at TIMESTAMP)");
    jdbc.execute("CREATE TABLE IF NOT EXISTS local_question_request(request_id VARCHAR(36) PRIMARY KEY,application_id VARCHAR(36),binding_revision BIGINT,expires_at TIMESTAMP,result_hash VARCHAR(64),created_at TIMESTAMP)");
    for(String table:List.of("local_question_request","private_form_observation","form_workspace","form_workspace_target","app_member"))jdbc.update("DELETE FROM "+table);
    for(long id:new long[]{1,2})jdbc.update("INSERT INTO app_member(id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at) VALUES(?,?,?,'USER','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",id,id+"@example.test","합성회원"+id);
    when(gateway.target(anyString(),anyString())).thenReturn(Map.of("sourcePosting","synthetic:posting","sourcePosition","synthetic:position","applicationUrl",url,"title","합성 공고","positionName","합성 직무"));
  }
  String app(){return (String)workspace.create(1,"synthetic:posting","synthetic:position").get("applicationId");}
  String request(String app){return (String)service.request(1,app).get("requestId");}
  String root(String app){return "/api/v1/application-form-workspaces/"+app+"/local-questions/requests";}
  RequestPostProcessor owner(long id){return authentication(new UsernamePasswordAuthenticationToken(new AuthenticatedMember(id,id+"@example.test","합성회원","USER"),null,List.of()));}
  Map<String,Object> result(String request){
    String preview="1. 😀 합성 문항";
    var sector=new LinkedHashMap<String,Object>();sector.put("id","7");sector.put("organization","합성 조직");sector.put("job","합성 직무");sector.put("location","");sector.put("status","observed");sector.put("reason",null);
    sector.put("previewText",preview);sector.put("previewSha256",FormObservationValidator.hash(preview));
    sector.put("questions",List.of(Map.of("order",1,"text","😀 합성 문항","start",3,"end",preview.codePointCount(0,preview.length()))));
    return new LinkedHashMap<>(Map.of("contractVersion","lg-question-preview.v1","requestId",request,"noticeId","123","applicationUrl",url,"observedAt",Instant.now().toString(),"durationMs",30,"coverage","official_sector_previews_only","sectors",List.of(sector)));
  }
  byte[] bytes(Map<String,Object> result){return FormWorkspaceService.json(result).getBytes(StandardCharsets.UTF_8);}
  Map<String,Object> extended(String request){
    var value=result(request);value.put("contractVersion","lg-question-collection.v2");value.put("coverage","sector_previews_and_available_form_metadata");
    var q=new LinkedHashMap<String,Object>();q.put("noticeId","123");q.put("sectorId","7");q.put("sequence",1);q.put("title","합성 제목");
    q.put("text","😀 합성 문항");q.put("guide","합성 안내");q.put("minLength",100);q.put("maxLength",700);q.put("required",null);
    var form=new LinkedHashMap<String,Object>();form.put("authentication","authenticated");form.put("status","observed");form.put("reason",null);
    form.put("lengthPolicy","lg-textarea-utf16-lf.v1");form.put("questions",List.of(q));value.put("formMetadata",form);rehash(form);return value;
  }
  void rehash(Map<String,Object> form){String source=FormWorkspaceService.json(form.get("questions"));form.put("sourceText",source);form.put("sourceSha256",FormObservationValidator.hash(source));}
  @Test void authenticatedMetadataIsStoredOnlyForExplicitSector() throws Exception {
    String id=app(),req=request(id);var value=extended(req);
    var sectors=new ArrayList<>((List<Map<String,Object>>)value.get("sectors"));var second=new LinkedHashMap<>(sectors.getFirst());second.put("id","9");sectors.add(second);value.put("sectors",sectors);
    mvc.perform(post(root(id)+"/"+req+"/result").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(bytes(value)))
      .andExpect(status().isOk()).andExpect(jsonPath("$.application.observation.collection.formMetadata.questions.length()").value(1))
      .andExpect(jsonPath("$.application.observation.collection.formMetadata.questions[0].sectorId").value("7"))
      .andExpect(jsonPath("$.application.observation.collection.formMetadata.questions[0].maxLength").value(700));
    mvc.perform(get("/api/v1/application-form-workspaces/"+id).with(owner(1))).andExpect(status().isOk())
      .andExpect(jsonPath("$.observation.coverageVerified").value(false)).andExpect(jsonPath("$.observation.noQuestionsConfirmed").value(false));
    assertThat(service.result(1,id,req,bytes(value)).get("replayed")).isEqualTo(true);
  }
  @Test void metadataScopeSecretsLimitsAndProjectionAreValidated(){
    String id=app(),req=request(id);
    for(String field:List.of("sectorId","noticeId","minLength","value","required","duplicate","source","authentication")){
      var value=extended(req);var form=(Map<String,Object>)value.get("formMetadata");var q=(Map<String,Object>)((List<?>)form.get("questions")).getFirst();
      switch(field){case "sectorId"->q.put(field,"9");case "noticeId"->q.put(field,"456");case "minLength"->q.put(field,800);
        case "value"->q.put(field,"SYNTHETIC_PRIVATE_ANSWER");case "required"->q.put(field,true);
        case "duplicate"->form.put("questions",List.of(q,q));case "authentication"->form.put(field,"anonymous");default->{}}
      rehash(form);if(field.equals("source")){form.put("sourceText","[]");form.put("sourceSha256",FormObservationValidator.hash("[]"));}
      assertThatThrownBy(()->service.result(1,id,req,bytes(value))).as(field).hasMessage("LG_QUESTION_RESULT_INVALID");
    }
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isZero();
  }
  @Test void emptyAuthenticatedFormDoesNotProveNoQuestions(){
    String id=app(),req=request(id);var value=extended(req);var form=(Map<String,Object>)value.get("formMetadata");
    form.put("status","unavailable");form.put("reason","EMPTY_FORM_NOT_PROOF_OF_ABSENCE");form.put("questions",List.of());rehash(form);
    service.result(1,id,req,bytes(value));var observation=(Map<String,Object>)workspace.get(1,id).get("observation");
    assertThat(observation.get("noQuestionsConfirmed")).isEqualTo(false);
  }
  @Test void ownerAndCsrfProtectBothEndpoints() throws Exception {
    String id=app(),req=request(id),path=root(id);
    mvc.perform(post(path)).andExpect(status().isForbidden());
    mvc.perform(post(path).with(owner(1))).andExpect(status().isForbidden());
    mvc.perform(post(path).with(owner(2)).with(csrf())).andExpect(status().isNotFound());
    mvc.perform(post(path+"/"+req+"/result").with(owner(2)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(bytes(result(req)))).andExpect(status().isNotFound());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isZero();
  }
  @Test void storesReadsAndReplaysWithoutDuplicating() throws Exception {
    String id=app(),req=request(id);byte[] body=bytes(result(req));
    mvc.perform(post(root(id)+"/"+req+"/result").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(body))
      .andExpect(status().isOk()).andExpect(jsonPath("$.stored").value(true)).andExpect(jsonPath("$.application.observation.collection.sectors[0].id").value("7"));
    assertThat(service.result(1,id,req,body).get("replayed")).isEqualTo(true);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isEqualTo(1);
    mvc.perform(get("/api/v1/application-form-workspaces/"+id).with(owner(1))).andExpect(status().isOk())
      .andExpect(jsonPath("$.observation.reviewApproved").value(false)).andExpect(jsonPath("$.observation.noQuestionsConfirmed").value(false))
      .andExpect(jsonPath("$.observation.collection.sectors[0].questions[0].text").value("😀 합성 문항"));
    var changed=result(req);changed.put("durationMs",40);
    assertThatThrownBy(()->service.result(1,id,req,bytes(changed))).hasMessage("LOCAL_QUESTION_RESULT_CONFLICT");
  }
  @Test void staleExpiredAndChangedSourceCannotStore(){
    String id=app(),req=request(id);request(id);
    assertThatThrownBy(()->service.result(1,id,req,bytes(result(req)))).hasMessage("FORM_WORKSPACE_CHANGED");
    String second=request(id);jdbc.update("UPDATE local_question_request SET expires_at=? WHERE request_id=?",java.sql.Timestamp.from(Instant.now().minusSeconds(1)),second);
    assertThatThrownBy(()->service.result(1,id,second,bytes(result(second)))).hasMessage("LOCAL_QUESTION_REQUEST_EXPIRED");
    String third=request(id);when(gateway.target(anyString(),anyString())).thenReturn(Map.of("changed",true));
    assertThatThrownBy(()->service.result(1,id,third,bytes(result(third)))).hasMessage("SOURCE_POSITION_CHANGED");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isZero();
  }
  @Test void targetExtraPersonalDataAndBadEvidenceAreRejected(){
    String id=app(),req=request(id);
    var wrong=result(req);wrong.put("noticeId","456");assertThatThrownBy(()->service.result(1,id,req,bytes(wrong))).hasMessage("LG_QUESTION_RESULT_INVALID");
    var personal=result(req);personal.put("cookie","synthetic-secret");assertThatThrownBy(()->service.result(1,id,req,bytes(personal))).hasMessage("LG_QUESTION_RESULT_INVALID");
    var evidence=result(req);var sector=(Map<String,Object>)((List<?>)evidence.get("sectors")).getFirst();
    sector.put("questions",List.of(Map.of("order",1,"text","다른 문항","start",3,"end",6)));
    assertThatThrownBy(()->service.result(1,id,req,bytes(evidence))).hasMessage("LG_QUESTION_RESULT_INVALID");
  }
  @Test void unavailableSectorPersistsWithoutBecomingNoQuestions(){
    String id=app(),req=request(id);var value=result(req);var sector=(Map<String,Object>)((List<?>)value.get("sectors")).getFirst();
    sector.put("status","unavailable");sector.put("reason","PREVIEW_NOT_AVAILABLE");sector.put("questions",List.of());sector.put("previewText","");sector.put("previewSha256",FormObservationValidator.hash(""));
    service.result(1,id,req,bytes(value));var observed=(Map<String,Object>)workspace.get(1,id).get("observation");
    assertThat(observed.get("noQuestionsConfirmed")).isEqualTo(false);assertThat(observed.get("coverageVerified")).isEqualTo(false);
  }
}
