package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jobis.api.auth.web.AuthenticatedMember;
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

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:formworkspace;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1","FORM_WORKSPACE_ENABLED=true"})
@AutoConfigureMockMvc
class FormWorkspaceIntegrationTest {
  @Autowired MockMvc mvc;@Autowired JdbcTemplate jdbc;@Autowired FormWorkspaceService service;
  @MockitoBean FormWorkspaceGateway gateway;
  static final String ROOT="/api/v1/application-form-workspaces";
  static final String SESSION="00000000-0000-4000-8000-000000000001";
  Map<String,Object> target;
  @BeforeEach void setup() {
    jdbc.execute("CREATE TABLE IF NOT EXISTS form_workspace_target(target_id VARCHAR(64) PRIMARY KEY,posting_ref VARCHAR(64),source_posting VARCHAR(200),source_position VARCHAR(200),application_url VARCHAR(2048),title VARCHAR(1000),position_name VARCHAR(1000),created_at TIMESTAMP)");
    jdbc.execute("CREATE TABLE IF NOT EXISTS form_workspace(application_id VARCHAR(36) PRIMARY KEY,member_id BIGINT,target_id VARCHAR(64),session_id VARCHAR(36),revision BIGINT DEFAULT 0,state VARCHAR(30),observation_id VARCHAR(64),updated_at TIMESTAMP,created_at TIMESTAMP,UNIQUE(member_id,target_id))");
    jdbc.execute("CREATE TABLE IF NOT EXISTS private_form_observation(observation_id VARCHAR(64) PRIMARY KEY,application_id VARCHAR(36),binding_revision BIGINT,payload CLOB,created_at TIMESTAMP)");
    jdbc.update("DELETE FROM private_form_observation");jdbc.update("DELETE FROM form_workspace");jdbc.update("DELETE FROM form_workspace_target");jdbc.update("DELETE FROM app_member");
    for(long id:new long[]{1,2})jdbc.update("INSERT INTO app_member(id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at) VALUES(?,?,?,'USER','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",id,id+"@example.test","합성회원"+id);
    target=Map.of("sourcePosting","synthetic:posting","sourcePosition","synthetic:position","applicationUrl","https://careers.lg.com/apply/detail?id=123","title","합성 공고","positionName","합성 직무");
    when(gateway.target(anyString(),anyString())).thenReturn(target);
    when(gateway.runner(eq("open"),anyMap())).thenReturn(Map.of("sessionId",SESSION,"ownerId","1","publicKey","synthetic"));
    when(gateway.runner(eq("capture"),anyMap())).thenAnswer(c->captureResult());
    when(gateway.runner(eq("command"),anyMap())).thenReturn(Map.of("status","applied"));
    when(gateway.runner(eq("revoke"),anyMap())).thenReturn(Map.of("status","revoked"));
    when(gateway.prepare(anyMap())).thenAnswer(c->prepared(c.getArgument(0)));
  }
  Map<String,Object> captureResult(){return Map.of("access","authenticated","observedAt",Instant.now().toString(),"selections",List.of(Map.of("key","job","value","dev")),
      "pageHash","a".repeat(64),"authenticationBasis","user_confirmed_current_page","stage",Map.of("form_present",true,"fields",List.of(Map.of("label","합성 지원 동기")),"unread_reasons",List.of("UNOBSERVED_BRANCHES_AND_STEPS")));}
  @SuppressWarnings("unchecked") Map<String,Object> prepared(Map<String,Object> input){
    var b=(Map<String,Object>)input.get("binding");var app=(Map<String,Object>)b.get("application");
    return Map.of("status","prepared","request",Map.of("application",app,"snapshot",Map.of("visibility","private","owner_id",app.get("owner_id"))),"preflight",Map.of("generation_authorized",false));
  }
  String app(long owner){return (String)service.create(owner,"synthetic:posting","synthetic:position").get("applicationId");}
  RequestPostProcessor owner(long id){return authentication(new UsernamePasswordAuthenticationToken(new AuthenticatedMember(id,id+"@example.test","합성회원","USER"),null,List.of()));}
  @Test void ownerCsrfAndNoCrossAccountCalls() throws Exception {
    String id=app(1);
    mvc.perform(get(ROOT+"/"+id)).andExpect(status().isUnauthorized());
    mvc.perform(get(ROOT+"/"+id).with(owner(2))).andExpect(status().isNotFound());
    mvc.perform(post(ROOT+"/"+id+"/open").with(owner(1))).andExpect(status().isForbidden());
    mvc.perform(post(ROOT+"/"+id+"/open").with(owner(2)).with(csrf())).andExpect(status().isNotFound());
    verify(gateway,never()).runner(anyString(),anyMap());
  }
  @Test void currentPageStoresPrivatelyAndCanBeReadAgain() throws Exception {
    String id=app(1);assertThat(app(1)).isEqualTo(id);assertThat(app(2)).isNotEqualTo(id);
    service.open(1,id);assertThat(service.capture(1,id,true).get("stored")).isEqualTo(true);
    mvc.perform(get(ROOT+"/"+id).with(owner(1))).andExpect(status().isOk())
      .andExpect(header().string("Cache-Control","no-store")).andExpect(jsonPath("$.state").value("observed_partial"))
      .andExpect(jsonPath("$.observation.capture.stages[0].fields[0].label").value("합성 지원 동기"))
      .andExpect(jsonPath("$.generationAuthorized").value(false));
    mvc.perform(get(ROOT+"/"+id).with(owner(2))).andExpect(status().isNotFound());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isEqualTo(1);
    service.revoke(1,id);assertThat(service.get(1,id).get("hasSession")).isEqualTo(false);
    assertThat(service.get(1,id).get("observation")).isNotNull();
  }
  @Test void loginRequiredAndMissingConfirmationNeverStore() {
    String id=app(1);service.open(1,id);
    assertThatThrownBy(()->service.capture(1,id,false)).hasMessage("CURRENT_POSITION_CONFIRMATION_REQUIRED");
    when(gateway.runner(eq("capture"),anyMap())).thenReturn(Map.of("access","needs_auth"));
    assertThat(service.capture(1,id,true).get("status")).isEqualTo("needs_auth");
    verify(gateway,never()).prepare(anyMap());assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isZero();
  }
  @Test void changedPageDuringCaptureCannotOverwriteNewerState() {
    String id=app(1);service.open(1,id);
    doAnswer(c->{service.command(1,id,Map.of("data","encrypted-synthetic"));return prepared(c.getArgument(0));}).when(gateway).prepare(anyMap());
    assertThatThrownBy(()->service.capture(1,id,true)).hasMessage("FORM_WORKSPACE_CHANGED");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isZero();
  }
  @Test void changedCatalogAndForeignPreparedOutputAreRejected() {
    String id=app(1);service.open(1,id);
    when(gateway.target(anyString(),anyString())).thenReturn(Map.of("changed",true));
    assertThatThrownBy(()->service.capture(1,id,true)).hasMessage("SOURCE_POSITION_CHANGED");
    when(gateway.target(anyString(),anyString())).thenReturn(target);
    doReturn(Map.of("status","prepared","request",Map.of("application",Map.of(),"snapshot",Map.of("visibility","private","owner_id","2")))).when(gateway).prepare(anyMap());
    assertThatThrownBy(()->service.capture(1,id,true)).hasMessage("FORM_PREPARE_TARGET_MISMATCH");
  }
  @Test void exactSupportedUrlsOnly() {
    for(String url:List.of("https://careers.lg.com/apply/detail?id=123"))
      FormWorkspaceGateway.allowedUrl(url);
    for(String url:List.of("https://127.0.0.1/","https://careers.lg.com.evil.test/","https://careers.lg.com/?token=secret","http://careers.lg.com/","https://careers.lg.com/?id=1&id=2"))
      assertThatThrownBy(()->FormWorkspaceGateway.allowedUrl(url)).hasMessage("FORM_PLATFORM_NOT_SUPPORTED");
  }
}
