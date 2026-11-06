package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** 기존 H2 자료·기기 fixture와 모의 모델만 사용한다. 실제 사이트/모델 요청은 없다. */
@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:web-action;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none","spring.sql.init.mode=always","FORM_WORKSPACE_ENABLED=true",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-material-test-schema.sql,classpath:cover-letter-test-schema.sql,classpath:application-profile-test-schema.sql,classpath:input-approval-test-schema.sql,classpath:input-job-test-schema.sql"})
class WebActionSuggestionIntegrationTest extends InputApprovalIntegrationTest {
  @Autowired InputJobService jobs;
  @Autowired WebActionSuggestionService actions;
  Map<String,Object> claimedJob() {
    jobs.create(1,new InputJobInput.Create(UUID.randomUUID(),"1",UUID.fromString((String)device.get("deviceId")),"p","j"));
    return (Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential")).get("job");
  }
  Map<String,Object> actionInput(Map<String,Object> job) {
    return new HashMap<>(Map.of("leaseToken",job.get("leaseToken"),"expectedOwnerId","1",
        "siteSessionId",UUID.randomUUID().toString(),"pageOrigin","https://careers.example.com","pageRevision","c".repeat(64),
        "sequence",1,"goal","승인 자료를 변경하지 않고 입력 후 임시저장","history",List.of(),
        "elements",List.of(Map.of("ref","e0","tag","button","role","button","name","Continue to next section",
            "valuePresent",false,"stateSha256","d".repeat(64)))));
  }
  ResultActions action(Map<String,Object> d,Map<String,Object> job,Map<String,Object> input) throws Exception {
    return agent(d,"jobs/"+job.get("id")+"/actions/suggest",input);
  }
  FormWorkspaceGateway.ActionSuggestion model(String action,Object ref) {
    var value=new HashMap<String,Object>();value.put("action",action);value.put("element_ref",ref);
    return new FormWorkspaceGateway.ActionSuggestion(value,"synthetic-model");
  }
  @Test void actionGenericButtonProposalRequiresNoLegacyControlAndGrantsNoWrites() throws Exception {
    var job=claimedJob();var input=actionInput(job);
    var element=new HashMap<>(((List<Map<String,Object>>)input.get("elements")).getFirst());
    element.put("accept",List.of(".pdf"));element.put("multiple",false);element.put("disabled",false);element.put("min","1");element.put("max","10");element.put("step","1");
    element.put("pattern","[0-9]+");element.put("minLength",2);
    element.put("limits",List.of(Map.of("unit","UTF16","max",500,"basis","native")));element.put("disabledOptions",List.of(0));input.put("elements",List.of(element));
    Timestamp lease=jdbc.queryForObject("SELECT lease_until FROM automation_input_job WHERE id=?",Timestamp.class,job.get("id"));
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{
      Map<String,Object> request=call.getArgument(0);
      assertThat(request.keySet()).containsExactlyInAnyOrder("schema_version","goal","history","elements","target","materials","execution_state");
      assertThat(json.writeValueAsString(request)).contains("Continue to next section","valuePresent","stateSha256")
          .doesNotContain("leaseToken","credential","expectedOwnerId","storage_key",document,answer,material,file);
      assertThat(json.writeValueAsString(request)).contains(".pdf","disabledOptions","UTF16","500","native","[0-9]+","minLength");
      assertThat((String)call.getArgument(1)).isEqualTo("https://careers.example.com");return model("click","e0");
    });
    action(device,job,input).andExpect(status().isOk()).andExpect(jsonPath("$.suggestion.action").value("click"))
        .andExpect(jsonPath("$.suggestion.element_ref").value("e0")).andExpect(jsonPath("$.pageRevision").value(input.get("pageRevision")))
        .andExpect(jsonPath("$.inputAuthorized").value(false)).andExpect(jsonPath("$.submissionAuthorized").value(false))
        .andExpect(jsonPath("$.observationHash").isString());
    assertThat(jdbc.queryForObject("SELECT state FROM automation_input_job WHERE id=?",String.class,job.get("id"))).isEqualTo("observing");
    assertThat(jdbc.queryForObject("SELECT lease_until FROM automation_input_job WHERE id=?",Timestamp.class,job.get("id"))).isEqualTo(lease);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_approval",Integer.class)).isZero();
  }
  @Test void actionRejectsDifferentDeviceOwnerOriginAndBrowserRequestBeforeModel() throws Exception {
    var job=claimedJob();var input=actionInput(job);
    var other=pc.begin("다른 PC","action-other");pc.approve(1,(String)other.get("connectionCode"));
    action(other,job,input).andExpect(status().isForbidden());
    input.put("expectedOwnerId","2");action(device,job,input).andExpect(status().isConflict());input.put("expectedOwnerId","1");
    input.put("pageOrigin","https://another.example.com");action(device,job,input).andExpect(status().isUnprocessableContent());
    input.put("pageOrigin","https://careers.example.com");input.put("leaseToken","f".repeat(64));
    action(device,job,input).andExpect(status().isConflict());
    mvc.perform(post(path(device,"jobs/"+job.get("id")+"/actions/suggest"))
        .header("Authorization","Bearer "+device.get("credential")).header("Origin","https://example.test")
        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isUnauthorized());
    verify(gateway,never()).suggestAction(any(),anyString());
  }
  @ParameterizedTest @ValueSource(strings={"cancel","lease","device","target"})
  void actionRechecksAuthorityAndSourceAfterSlowModel(String changed) throws Exception {
    var job=claimedJob();var input=actionInput(job);
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{
      switch(changed) {
        case "cancel" -> jdbc.update("UPDATE automation_input_job SET state='cancelled' WHERE id=?",job.get("id"));
        case "lease" -> jdbc.update("UPDATE automation_input_job SET lease_until=? WHERE id=?",Timestamp.from(Instant.now().minusSeconds(1)),job.get("id"));
        case "device" -> jdbc.update("UPDATE pc_question_device SET state='revoked' WHERE device_id=?",device.get("deviceId"));
        case "target" -> when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl","https://careers.example.com/changed","title","변경","positionName","직무"));
      }
      return model("click","e0");
    });
    var response=action(device,job,input).andReturn().getResponse();
    assertThat(response.getStatus()).isIn(401,409);assertThat(response.getContentAsString()).doesNotContain("suggestion");
  }
  @Test void actionBindsExistingObservationAndRejectsChangedRevision() throws Exception {
    var job=claimedJob();var observationInput=observationInput();
    var observation=body(agent(device,"observations",observationInput).andExpect(status().isOk()));
    jobs.observed((String)device.get("deviceId"),(String)device.get("credential"),(String)job.get("id"),
        new InputJobInput.Observed((String)job.get("leaseToken"),UUID.fromString((String)observation.get("id"))));
    var input=actionInput(job);input.put("siteSessionId",observationInput.get("siteSessionId"));
    input.put("anchorObservationId",observation.get("id"));input.put("anchorObservationHash",observation.get("observationHash"));
    input.put("anchorPageRevision",observationInput.get("pageRevision"));
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{
      jdbc.update("UPDATE automation_input_observation SET observation_hash=? WHERE id=?","f".repeat(64),observation.get("id"));
      return model("click","e0");
    });
    action(device,job,input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_OBSERVATION_CHANGED"));
  }
  @Test void actionUnknownRefsSubmitAndExtraOutputCannotBecomeSuggestions() throws Exception {
    var job=claimedJob();var input=actionInput(job);int sequence=0;
    var extra=new FormWorkspaceGateway.ActionSuggestion(Map.of("action","click","element_ref","e0","code","private-marker"),"synthetic-model");
    for(var invalid:List.of(model("submit","e0"),model("fill","e999"),model("done","e0"),extra)) {
      input.put("sequence",++sequence);when(gateway.suggestAction(any(),anyString())).thenReturn(invalid);
      action(device,job,input).andExpect(status().isBadGateway()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESPONSE_INVALID"));
    }
  }
  @Test void actionStrictBudgetsAndUnknownSecretFieldsFailBeforeInference() throws Exception {
    var job=claimedJob();var input=actionInput(job);input.put("cookie","private-marker");
    var response=action(device,job,input).andExpect(status().isUnprocessableContent()).andReturn().getResponse();
    assertThat(response.getContentAsString()).doesNotContain("private-marker");input.remove("cookie");
    var element=new HashMap<>(((List<Map<String,Object>>)input.get("elements")).getFirst());
    element.put("type","password");input.put("elements",List.of(element));
    action(device,job,input).andExpect(status().isUnprocessableContent());element.remove("type");
    element.put("value","private-marker");action(device,job,input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RAW_VALUE_FORBIDDEN"));element.remove("value");
    input.put("elements",List.of(element,element));action(device,job,input).andExpect(status().isUnprocessableContent());
    mvc.perform(post(path(device,"jobs/"+job.get("id")+"/actions/suggest")).header("Authorization","Bearer "+device.get("credential"))
        .contentType(MediaType.APPLICATION_JSON).content(" ".repeat(524289))).andExpect(status().isContentTooLarge());
    verify(gateway,never()).suggestAction(any(),anyString());
  }
  @Test void actionKeepsLargeLegalObservationWithoutDroppingFieldsOrOptions() throws Exception {
    var job=claimedJob();var input=actionInput(job);var elements=new ArrayList<Map<String,Object>>();
    for(int i=0;i<160;i++)elements.add(Map.of("ref","e"+i,"tag","select","role","combobox","name","학교 및 직무 선택 "+i,"context","반복 이력의 개별 원문 라벨을 유지합니다. ".repeat(15),"options",List.of("학교 A","학교 B"),"selected",List.of(),"disabledOptions",List.of(1)));
    input.put("elements",elements);assertThat(json.writeValueAsBytes(input).length).isGreaterThan(60000).isLessThan(524288);
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{var request=(Map<String,Object>)call.getArgument(0);assertThat((List<?>)request.get("elements")).hasSize(160);assertThat(json.writeValueAsString(request)).contains("e159","학교 B");return model("select","e159");});
    action(device,job,input).andExpect(status().isOk()).andExpect(jsonPath("$.suggestion.element_ref").value("e159"));
  }
  @Test void actionOlderInflightObservationIsNotReturnedAfterNewerRequest() throws Exception {
    var job=claimedJob();var first=actionInput(job);var second=new HashMap<>(first);second.put("sequence",2);second.put("pageRevision","d".repeat(64));
    var calls=new AtomicInteger();
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{
      if(calls.incrementAndGet()==1) {
        var newer=actions.suggest((String)device.get("deviceId"),(String)device.get("credential"),(String)job.get("id"),json.convertValue(second,WebActionInput.Request.class));
        assertThat(newer.sequence()).isEqualTo(2);
      }
      return model("click","e0");
    });
    action(device,job,first).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_OBSERVATION_SUPERSEDED"));
    action(device,job,first).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_SEQUENCE_STALE"));
  }
}
