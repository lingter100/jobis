package com.jobis.api.formobservation;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 다음 행동 제안만 반환한다. 회원 원문·파일·세션과 쓰기 승인은 이 경로에서 조회하지 않는다. */
@Service
public class WebActionSuggestionService {
  private final InputJobService jobs;
  private final FormWorkspaceGateway gateway;
  private final ObjectMapper json;
  private final Clock clock;
  private final WebActionCatalogReader catalog;
  private final Map<String,Pending> latest=new ConcurrentHashMap<>();
  private record Pending(long sequence,UUID session,String hash,String revision,List<WebActionInput.Element> elements,
      WebActionInput.Proposal suggestion,Instant expires) {}
  record BoundObservation(String revision,List<WebActionInput.Element> elements,WebActionInput.Proposal suggestion) {}
  BoundObservation bound(String device,String job,long sequence,UUID session,String hash) {
    synchronized(latest) {
      var value=latest.get(device+":"+job);
      require(value!=null&&value.sequence==sequence&&value.session.equals(session)&&value.hash.equals(hash)
          &&value.suggestion!=null&&clock.instant().isBefore(value.expires),409,"WEB_ACTION_OBSERVATION_STALE");
      return new BoundObservation(value.revision,value.elements,value.suggestion);
    }
  }
  private static final Set<String> ACTIONS=Set.of("click","fill","select","check","upload","done","needs_user_input");
  public WebActionSuggestionService(InputJobService jobs,FormWorkspaceGateway gateway,ObjectMapper json,Clock clock,WebActionCatalogReader catalog) {
    this.jobs=jobs;this.gateway=gateway;this.json=json;this.clock=clock;this.catalog=catalog;
  }
  private static void require(boolean ok,int status,String code) {if(!ok)throw new FormWorkspaceService.Failure(status,code);}
  @SuppressWarnings("unchecked")
  public WebActionInput.Response suggest(String device,String credential,String id,WebActionInput.Request input) {
    require(input.elements().stream().map(WebActionInput.Element::ref).distinct().count()==input.elements().size(),422,"WEB_ACTION_DUPLICATE_REF");
    require(input.elements().stream().noneMatch(e->Set.of("password","hidden","reset").contains(Objects.toString(e.type(),"").toLowerCase(Locale.ROOT))),422,"WEB_ACTION_CONTROL_INVALID");
    require(input.elements().stream().allMatch(e->e.value()==null||e.value().isEmpty()),422,"WEB_ACTION_RAW_VALUE_FORBIDDEN");
    var before=jobs.webActionContext(device,credential,id,input);
    var approved=catalog.read(before.owner(),device,id);
    var state=input.executionState()==null?new WebActionInput.ExecutionState("not_requested","not_checked"):input.executionState();
    var observed=new LinkedHashMap<String,Object>(Map.of("schema_version","web-action.model-observation.v3","goal",input.goal(),"history",input.history(),"elements",input.elements(),
        "target",approved.target(),"execution_state",Map.of("save_status",state.saveStatus(),"readback_status",state.readbackStatus())));
    observed.put("materials",approved.materials());
    String canonical=FormObservationValidator.canonical(json.convertValue(observed,Map.class));
    require(canonical.getBytes(StandardCharsets.UTF_8).length<=524288,413,"WEB_ACTION_OBSERVATION_TOO_LARGE");
    String observationHash=FormObservationValidator.hash(canonical);
    String key=device+":"+id;
    var pending=new Pending(input.sequence(),input.siteSessionId(),observationHash,input.pageRevision(),input.elements(),null,clock.instant().plusSeconds(300));
    synchronized(latest) {
      latest.entrySet().removeIf(e->!clock.instant().isBefore(e.getValue().expires));
      require(latest.size()<1000 || latest.containsKey(key),429,"WEB_ACTION_CAPACITY");
      var previous=latest.get(key);
      require(previous==null || previous.session.equals(pending.session),409,"WEB_ACTION_SESSION_CHANGED");
      require(previous==null || pending.sequence>previous.sequence,409,"WEB_ACTION_SEQUENCE_STALE");
      latest.put(key,pending);
    }
    FormWorkspaceGateway.ActionSuggestion response;
    try {response=gateway.suggestAction(json.convertValue(observed,Map.class),before.origin());}
    catch(FormWorkspaceService.Failure error){jobs.actionModelTrace(before.owner(),device,id,input.sequence(),"action",
        error instanceof FormWorkspaceGateway.ModelFailure model?model.modelRef:null,error.code);throw error;}
    jobs.actionModelTrace(before.owner(),device,id,input.sequence(),"action",response.modelRef(),null);
    var after=jobs.webActionContext(device,credential,id,input);
    require(before.equals(after),409,"WEB_ACTION_CONTEXT_CHANGED");
    require(approved.fingerprint().equals(catalog.read(after.owner(),device,id).fingerprint()),409,"WEB_ACTION_MATERIAL_SCOPE_CHANGED");
    synchronized(latest) {require(latest.get(key)==pending,409,"WEB_ACTION_OBSERVATION_SUPERSEDED");}
    var value=response.suggestion();
    require(value!=null&&value.keySet().equals(Set.of("action","element_ref"))
        &&value.get("action") instanceof String action&&ACTIONS.contains(action),502,"WEB_ACTION_RESPONSE_INVALID");
    String action=(String)value.get("action");Object ref=value.get("element_ref");
    boolean terminal=Set.of("done","needs_user_input").contains(action);
    require(terminal?ref==null:ref instanceof String s&&input.elements().stream().anyMatch(e->e.ref().equals(s)),502,"WEB_ACTION_RESPONSE_INVALID");
    require(response.modelRef()!=null&&response.modelRef().matches("[A-Za-z0-9_.:/-]{1,200}"),502,"WEB_ACTION_RESPONSE_INVALID");
    var suggestion=new WebActionInput.Proposal(action,(String)ref);
    synchronized(latest) {
      require(latest.get(key)==pending,409,"WEB_ACTION_OBSERVATION_SUPERSEDED");
      latest.put(key,new Pending(pending.sequence,pending.session,pending.hash,pending.revision,pending.elements,suggestion,pending.expires));
    }
    return new WebActionInput.Response("web-action-suggestion.v1",id,input.sequence(),input.siteSessionId(),
        input.pageRevision(),observationHash,response.modelRef(),suggestion,false,false,approved.target(),approved.inventory());
  }
}
