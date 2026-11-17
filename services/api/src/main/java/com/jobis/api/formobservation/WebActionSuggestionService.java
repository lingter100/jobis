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
  private static final java.util.regex.Pattern FEEDBACK_REF=java.util.regex.Pattern.compile("\"ref\":\"(e[0-9]{1,4})\"");
  /**
   * 기존 선택 비교 요청에 모델이 needs_user_input으로 답했을 때 비교할 요소의 ref. 그 밖에는 null.
   * 비교 대상은 직전 안내가 가리킨 요소 하나뿐이다. 화면에 다른 요소가 함께 보여도 같다
   * (2026-11-14 윈스 재직상태: 요소 13개가 함께 관찰돼 보정이 적용되지 않았다).
   */
  static String existingChoiceComparison(List<WebActionInput.Element> elements,List<String> history,String action) {
    if(!"needs_user_input".equals(action)||elements==null||elements.isEmpty()||history==null||history.isEmpty())return null;
    String last=history.getLast();
    if(last==null||!last.contains("\"result\":\"existing_choice_requires_comparison\""))return null;
    var matched=FEEDBACK_REF.matcher(last);if(!matched.find())return null;
    String ref=matched.group(1);
    var targets=elements.stream().filter(element->ref.equals(element.ref())).toList();
    if(targets.size()!=1)return null;
    var element=targets.getFirst();
    boolean radio="radio".equals(element.role())||"radio".equalsIgnoreCase(Objects.toString(element.type(),""));
    return radio&&Boolean.TRUE.equals(element.checked())?ref:null;
  }
  /** 빈 첨부 칸 재검토 요청(파일 입력 하나만 관찰)에 모델이 needs_user_input으로 답했을 때 첨부할 요소의 ref. 그 밖에는 null. */
  static String pendingFileUpload(List<WebActionInput.Element> elements,List<String> history,String action) {
    if(!"needs_user_input".equals(action)||elements==null||elements.size()!=1||history==null||history.isEmpty())return null;
    var element=elements.getFirst();
    if(!"file".equalsIgnoreCase(Objects.toString(element.type(),""))||!Boolean.FALSE.equals(element.valuePresent())||Boolean.TRUE.equals(element.disabled()))return null;
    String last=history.getLast();
    return last!=null&&last.contains("\"result\":\"independent_file_pending\"")&&last.contains("\"ref\":\""+element.ref()+"\"")?element.ref():null;
  }
  /**
   * 검색해서 고르는 입력 칸에 고르기(select)를 쓰라고 알린 직후, 모델이 같은 칸에 다시 글자 입력(fill)으로 답했는지.
   * 그때는 고르기로 바꾼다. 글자만 넣으면 법인 표기만 다른 이름('(주)안랩'과 '주식회사 안랩')을 같은 회사로 맞추지 못하고 사이트가 글자를 지운다
   * (2026-11-17 그리팅 다우데이타 회사명: 글자 입력을 다섯 번 되풀이한 뒤 '직접 입력하기' 선택지를 눌러 작업이 끝남).
   * 어느 칸이 검색 칸인지는 PC가 정해 알린다. 사이트 규약이 검색 입력을 정한 칸과 이메일 칸은 PC가 알리지 않으므로 바뀌지 않는다.
   */
  static boolean searchFieldFillBecomesSelect(List<WebActionInput.Element> elements,List<String> history,String action,Object ref) {
    if(!"fill".equals(action)||!(ref instanceof String chosen)||elements==null||history==null||history.isEmpty())return false;
    String last=history.getLast();
    if(last==null||!last.contains("\"result\":\"search_selection_action_required\"")||!last.contains("\"ref\":\""+chosen+"\""))return false;
    return elements.stream().filter(element->chosen.equals(element.ref())).anyMatch(element->"combobox".equals(element.role())
        &&"input".equals(element.tag())&&!"email".equalsIgnoreCase(Objects.toString(element.type(),"")));
  }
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
    // 사이트가 미리 골라 둔 선택 하나만 보여 주고 승인 원본과 비교하라고 했는데 모델이 '사용자 확인 필요'로 답하면,
    // 비교를 건너뛰지 않고 그 선택의 확인(check)으로 바꾼다. 확인은 승인 원본과 정확히 같을 때만 통과하고 다르면 실행 전에 거절된다
    // (2026-11-14 윈스 2단계: 졸업구분·학위·입학구분의 기본 선택에서 같은 답을 반복하다 멈춤).
    String compared=existingChoiceComparison(input.elements(),input.history(),action);
    if(compared!=null){action="check";ref=compared;}
    // 맞는 승인 파일이 하나 있는 빈 첨부 칸만 보여 주고 다시 판단하라고 했는데 모델이 '사용자 확인 필요'로 답하면 첨부(upload)로 바꾼다.
    // 어떤 파일을 넣을지는 뒤의 승인 파일 대조가 정하고, 맞는 파일이 없으면 실행 전에 거절된다(2026-11-14 토스 이력서 첨부).
    String pendingFile=pendingFileUpload(input.elements(),input.history(),action);
    if(pendingFile!=null){action="upload";ref=pendingFile;}
    if(searchFieldFillBecomesSelect(input.elements(),input.history(),action,ref))action="select";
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
