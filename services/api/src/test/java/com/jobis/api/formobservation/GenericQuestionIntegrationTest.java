package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;

/** 중앙 API/저장 계약 검증. 모델·사이트는 합성 mock이며 실사이트 정확도가 아니다. */
@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:genericquestions;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1","FORM_WORKSPACE_ENABLED=true","WEB_ACTION_PROGRAM_ENABLED=true"})
class GenericQuestionIntegrationTest extends PcQuestionIntegrationTest {
  final String genericUrl="https://careers.example.test/jobs/123";
  @Override @BeforeEach void setup(){super.setup();jdbc.execute("ALTER TABLE pc_question_device ADD COLUMN IF NOT EXISTS generic_action_seen_at TIMESTAMP");}
  String genericApp(){
    when(gateway.target(anyString(),anyString())).thenReturn(Map.of("sourcePosting","synthetic:posting","sourcePosition","synthetic:position","applicationUrl",genericUrl,"title","합성 공고","positionName","합성 직무"));
    return app();
  }
  Map<String,Object> genericClaim(Map<String,Object>d){return (Map<String,Object>)pc.claim(id(d),token(d),true).get("job");}
  Map<String,Object> genericResult(Map<String,Object>job){
    var q=new LinkedHashMap<String,Object>();q.put("fieldRef","e1");q.put("text","  지원 동기\n원문 그대로 😀  ");q.put("maxLength",500);q.put("lengthUnit","UTF16");q.put("required",true);
    var result=new LinkedHashMap<String,Object>();result.put("contractVersion","generic-question-collection.v1");result.put("requestId",job.get("requestId"));result.put("applicationUrl",genericUrl);result.put("observedAt",Instant.now().toString());result.put("durationMs",40);result.put("coverage","observed_pages_only");
    result.put("pages",List.of(Map.of("pageUrl",genericUrl,"pageHash","a".repeat(64),"questions",List.of(q))));result.put("unreadReasons",List.of("CONDITIONAL_AND_OTHER_STEPS_NOT_VERIFIED"));result.put("modelRef","synthetic-model");return result;
  }
  QuestionSuggestionInput.Request modelRequest(Map<String,Object>job){
    return new QuestionSuggestionInput.Request(gen(job),lease(job),"https://careers.example.test",new LinkedHashMap<>(Map.of("schema_version","generic-question-model-observation.v1","history",List.of(),"elements",List.of(
        Map.of("ref","e1","tag","textarea","role","textbox","name","지원 동기"),Map.of("ref","e2","tag","button","role","tab","name","다음"),Map.of("ref","e3","tag","button","role","button","name","임시저장")))));
  }
  Map<String,Object> terminal(String action,String ref){var value=new LinkedHashMap<String,Object>();value.put("action",action);value.put("element_ref",ref);return value;}
  @Test void onlyNewCapablePcClaimsGenericQuestionsAndOldLgStillWorks()throws Exception{
    var d=paired();String app=genericApp();var queued=pc.enqueue(1,app,id(d),false);
    assertThat(queued.get("adapterId")).isEqualTo("generic-question.v1");assertThat(claim(d)).isEmpty();
    mvc.perform(post("/api/v1/pc-question-agent/devices/"+id(d)+"/claim").header("Authorization","Bearer "+token(d)).header("X-Jobis-Capabilities","generic-action.v1"))
      .andExpect(status().isOk()).andExpect(jsonPath("$.job").isEmpty());
    mvc.perform(post("/api/v1/pc-question-agent/devices/"+id(d)+"/claim").header("Authorization","Bearer "+token(d)).header("X-Jobis-Capabilities","generic-question.v1,generic-action.v1"))
      .andExpect(status().isOk()).andExpect(jsonPath("$.job.adapterId").value("generic-question.v1"));
  }
  @Test void exactQuestionsPersistPrivatelyReplayAndCacheWithoutCreatingNewJob(){
    var d=paired();String app=genericApp();pc.enqueue(1,app,id(d),false);var j=genericClaim(d);var value=genericResult(j);
    assertThat(pc.complete(id(d),token(d),job(j),gen(j),lease(j),bytes(value)).get("stored")).isEqualTo(true);
    var observation=(Map<String,Object>)workspace.get(1,app).get("observation");
    assertThat(observation.get("contractVersion")).isEqualTo("generic-question-observation.v1");assertThat(observation.get("coverageVerified")).isEqualTo(false);
    assertThat(observation.get("collection")).isEqualTo(value);assertThat(observation.get("noQuestionsConfirmed")).isEqualTo(false);
    assertThat(pc.complete(id(d),token(d),job(j),gen(j),lease(j),bytes(value)).get("replayed")).isEqualTo(true);
    assertThat(pc.enqueue(1,app,null,false).get("state")).isEqualTo("cached");
    assertThatThrownBy(()->pc.enqueue(1,app,null,true)).hasMessage("PC_DEVICE_REQUIRED");
    assertThatThrownBy(()->workspace.get(2,app)).hasMessage("FORM_WORKSPACE_NOT_FOUND");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation",Integer.class)).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_job",Integer.class)).isEqualTo(1);
  }
  @Test void emptyResultRemainsPartialAndUnsafeExtraDataCannotBeStored(){
    var d=paired();String app=genericApp();pc.enqueue(1,app,id(d),false);var j=genericClaim(d);
    for(String kind:List.of("value","origin","limit","coverage","timestamp","duplicate")){
      var value=genericResult(j);var page=(Map<String,Object>)((List<?>)value.get("pages")).getFirst();var q=(Map<String,Object>)((List<?>)page.get("questions")).getFirst();
      switch(kind){case "value"->q.put("value","PRIVATE_MARKER");case "origin"->{page=new LinkedHashMap<>(page);page.put("pageUrl","https://elsewhere.example.test/jobs/123");value.put("pages",List.of(page));}
        case "limit"->q.put("lengthUnit",null);case "coverage"->value.put("coverage","all_questions_complete");case "timestamp"->value.put("observedAt","2000-01-01T00:00:00Z");case "duplicate"->value.put("pages",List.of(page,page));}
      var input=bytes(value);assertThatThrownBy(()->pc.complete(id(d),token(d),job(j),gen(j),lease(j),input)).as(kind).hasMessage("GENERIC_QUESTION_RESULT_INVALID");
    }
    var value=genericResult(j);value.put("pages",List.of());pc.complete(id(d),token(d),job(j),gen(j),lease(j),bytes(value));
    assertThat(((Map<?,?>)workspace.get(1,app).get("questionCache")).get("previewReusable")).isEqualTo(false);
    assertThat(((Map<?,?>)workspace.get(1,app).get("observation")).get("noQuestionsConfirmed")).isEqualTo(false);
  }
  @Test void leaseOriginAndRawValuesProtectModelCallsBeforeAnyInference(){
    var d=paired();String app=genericApp();pc.enqueue(1,app,id(d),false);var j=genericClaim(d);var req=modelRequest(j);
    assertThatThrownBy(()->pc.suggestQuestions(id(d),token(d),job(j),new QuestionSuggestionInput.Request(gen(j),"a".repeat(43),req.pageOrigin(),req.observation()))).hasMessage("PC_LEASE_LOST");
    assertThatThrownBy(()->pc.suggestQuestions(id(d),token(d),job(j),new QuestionSuggestionInput.Request(gen(j),lease(j),"https://other.example.test",req.observation()))).hasMessage("PC_QUESTION_ORIGIN_MISMATCH");
    var bad=new LinkedHashMap<>(req.observation());bad.put("elements",List.of(Map.of("ref","e1","tag","textarea","role","textbox","name","질문","value","PRIVATE_MARKER")));
    assertThatThrownBy(()->pc.suggestQuestions(id(d),token(d),job(j),new QuestionSuggestionInput.Request(gen(j),lease(j),req.pageOrigin(),bad))).hasMessage("QUESTION_MODEL_REQUEST_INVALID");
    verify(gateway,never()).suggestQuestions(anyMap(),anyString());
  }
  @Test void validatesModelRefsAndRechecksCancellationAfterInference()throws Exception{
    var d=paired();String app=genericApp();pc.enqueue(1,app,id(d),false);var j=genericClaim(d);var req=modelRequest(j);
    when(gateway.suggestQuestions(anyMap(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("question_refs",List.of("e1"),"next_action",terminal("done",null)),"synthetic-model"));
    String path="/api/v1/pc-question-agent/devices/"+id(d)+"/jobs/"+job(j)+"/question-suggestions";
    String input=FormWorkspaceService.json(Map.of("generation",req.generation(),"leaseToken",req.leaseToken(),"pageOrigin",req.pageOrigin(),"observation",req.observation()));
    mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(input)).andExpect(status().isUnauthorized());
    mvc.perform(post(path).header("Authorization","Bearer "+token(d)).contentType(MediaType.APPLICATION_JSON).content(input))
      .andExpect(status().isOk()).andExpect(jsonPath("$.suggestion.question_refs[0]").value("e1")).andExpect(jsonPath("$.modelRef").value("synthetic-model"));
    when(gateway.suggestQuestions(anyMap(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("question_refs",List.of("e1"),"next_action",terminal("click","e3")),"synthetic-model"));
    assertThatThrownBy(()->pc.suggestQuestions(id(d),token(d),job(j),req)).hasMessage("QUESTION_MODEL_RESPONSE_INVALID");
    when(gateway.suggestQuestions(anyMap(),anyString())).thenAnswer(invocation->{pc.cancel(1,app,job(j));return new FormWorkspaceGateway.ActionSuggestion(Map.of("question_refs",List.of("e1"),"next_action",terminal("done",null)),"synthetic-model");});
    assertThatThrownBy(()->pc.suggestQuestions(id(d),token(d),job(j),req)).hasMessage("PC_LEASE_LOST");
  }
  @Test void oldServerRunnerAndOldLocalBridgeCannotRunGenericTarget(){
    String app=genericApp();assertThatThrownBy(()->workspace.open(1,app)).hasMessage("FORM_PLATFORM_NOT_SUPPORTED");
    assertThatThrownBy(()->service.request(1,app)).hasMessage("LG_QUESTION_RESULT_INVALID");
    verify(gateway,never()).runner(anyString(),anyMap());
  }
}
