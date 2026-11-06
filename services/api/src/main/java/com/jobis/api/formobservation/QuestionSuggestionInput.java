package com.jobis.api.formobservation;

import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;

/** 실행권과 DOM 선택 판단을 분리한다. 자료 원문·입력값·임의 동작은 받지 않는다. */
final class QuestionSuggestionInput {
  private QuestionSuggestionInput() {}
  record Request(long generation,String leaseToken,String pageOrigin,Map<String,Object> observation) {}
  private static final Set<String> ELEMENT_KEYS=Set.of("ref","tag","role","name","type","context","expanded","readonly","required","options","max_length","accept","multiple","disabled","min","max","step","pattern","minLength","limits","disabledOptions");
  private static final Pattern RISK=Pattern.compile("저장|제출|지원\\s*완료|삭제|추가|동의|서약|결제|로그인|비밀번호|인증|\\b(save|submit|delete|remove|add|consent|accept|purchase|login|password|sign\\s*in)\\b",Pattern.CASE_INSENSITIVE);
  private static final Pattern APPLY=Pattern.compile("지원\\s*하기|\\bapply\\b",Pattern.CASE_INSENSITIVE);
  private static final Set<String> FACT_TYPES=Set.of("email","tel","number","date","datetime-local","month","time","url","password","hidden");
  private static final Set<String> FACT_LABELS=Set.of("이름","성명","아이디","계정 아이디","로그인 아이디","이메일","이메일 주소","전화번호","휴대전화","휴대폰","휴대폰 번호","연락처","주소","우편번호","생년월일","학교","학교명","고등학교","대학교","대학원","전공","학과","회사명","고용주","직무명","직위","입학일","졸업일","입사일","퇴사일","name","full name","first name","last name","id","user id","username","email","email address","phone","phone number","address","postal code","date of birth","dob","school","school name","university","major","company name","employer","job title");
  private static void require(boolean ok){if(!ok)throw new FormWorkspaceService.Failure(422,"QUESTION_MODEL_REQUEST_INVALID");}
  @SuppressWarnings("unchecked") static Request parse(byte[] bytes){
    if(bytes.length>524288)throw new FormWorkspaceService.Failure(413,"QUESTION_MODEL_REQUEST_TOO_LARGE");
    try{
      var value=FormObservationValidator.read(new String(bytes,StandardCharsets.UTF_8));
      require(value.keySet().equals(Set.of("generation","leaseToken","pageOrigin","observation")));
      require(value.get("generation") instanceof Number n&&n.longValue()>=1&&n.longValue()<=3&&n.doubleValue()==n.longValue());
      require(value.get("leaseToken") instanceof String s&&s.matches("[A-Za-z0-9_-]{43}"));
      require(value.get("pageOrigin") instanceof String&&value.get("observation") instanceof Map);
      var request=new Request(((Number)value.get("generation")).longValue(),(String)value.get("leaseToken"),(String)value.get("pageOrigin"),(Map<String,Object>)value.get("observation"));
      validate(request);return request;
    }catch(FormWorkspaceService.Failure error){throw error;}
    catch(RuntimeException error){throw new FormWorkspaceService.Failure(422,"QUESTION_MODEL_REQUEST_INVALID");}
  }
  @SuppressWarnings("unchecked") static Map<String,Object> validate(Request request){
    require(request!=null&&request.generation()>=1&&request.generation()<=3&&request.leaseToken()!=null&&request.leaseToken().matches("[A-Za-z0-9_-]{43}"));
    WebActionInput.origin(request.pageOrigin(),true);
    var observation=request.observation();require(observation!=null&&observation.keySet().equals(Set.of("schema_version","history","elements"))
        &&"generic-question-model-observation.v1".equals(observation.get("schema_version")));
    require(observation.get("history") instanceof List<?> history&&history.size()<=20&&history.stream().allMatch(h->h instanceof String s&&s.length()<=2000));
    require(observation.get("elements") instanceof List<?> elements&&!elements.isEmpty()&&elements.size()<=256);
    var refs=new HashSet<String>();
    for(Object item:(List<?>)observation.get("elements")){
      require(item instanceof Map);var element=(Map<String,Object>)item;
      require(ELEMENT_KEYS.containsAll(element.keySet())&&element.keySet().containsAll(Set.of("ref","tag","role","name")));
      require(element.get("ref") instanceof String ref&&ref.matches("e[0-9]{1,4}")&&refs.add(ref));
      require(element.get("tag") instanceof String tag&&tag.matches("[a-z][a-z0-9-]{0,31}"));
      require(element.get("role") instanceof String role&&role.length()<=64&&element.get("name") instanceof String name&&name.length()<=1000);
      require(!Set.of("password","hidden","reset").contains(String.valueOf(element.getOrDefault("type",""))));
    }
    if(FormObservationValidator.canonical(observation).getBytes(StandardCharsets.UTF_8).length>524288)throw new FormWorkspaceService.Failure(413,"QUESTION_MODEL_REQUEST_TOO_LARGE");
    return observation;
  }
  @SuppressWarnings("unchecked") static void validateSuggestion(Map<String,Object> result,Map<String,Object> observation){
    boolean valid=result!=null&&result.keySet().equals(Set.of("question_refs","next_action"));
    if(!valid)throw new FormWorkspaceService.Failure(502,"QUESTION_MODEL_RESPONSE_INVALID");
    var elements=new HashMap<String,Map<String,Object>>();for(Object raw:(List<?>)observation.get("elements")){var e=(Map<String,Object>)raw;elements.put((String)e.get("ref"),e);}
    if(!(result.get("question_refs") instanceof List<?> refs)||refs.size()>100||new HashSet<>(refs).size()!=refs.size()
        ||refs.stream().anyMatch(ref->!(ref instanceof String)||!elements.containsKey(ref)||!questionTarget(elements.get(ref)))
        ||!(result.get("next_action") instanceof Map<?,?> action)||!action.keySet().equals(Set.of("action","element_ref")))
      throw new FormWorkspaceService.Failure(502,"QUESTION_MODEL_RESPONSE_INVALID");
    if("click".equals(action.get("action"))){
      var element=elements.get(action.get("element_ref"));if(element==null||!navigationTarget(element))throw new FormWorkspaceService.Failure(502,"QUESTION_MODEL_RESPONSE_INVALID");
    }else if(!"done".equals(action.get("action"))&&!"needs_user_input".equals(action.get("action"))||action.get("element_ref")!=null)
      throw new FormWorkspaceService.Failure(502,"QUESTION_MODEL_RESPONSE_INVALID");
  }
  static boolean questionTarget(Map<String,Object> e){
    String label=((String)e.get("name")).strip().replaceAll("[\\s*＊:：]+$","").toLowerCase(Locale.ROOT);
    String kind=String.valueOf(e.getOrDefault("type","")).toLowerCase(Locale.ROOT);
    return !Boolean.TRUE.equals(e.get("disabled"))&&!RISK.matcher((String)e.get("name")).find()
        &&(!label.isBlank()||!Objects.toString(e.get("context"),"").isBlank())
        &&!FACT_LABELS.contains(label)&&!FACT_TYPES.contains(kind)
        &&("textarea".equals(e.get("tag"))||"textbox".equals(e.get("role"))||"input".equals(e.get("tag"))&&Set.of("","text").contains(e.getOrDefault("type","")));
  }
  static boolean navigationTarget(Map<String,Object> e){
    String name=(String)e.get("name");boolean link="a".equals(e.get("tag"))||"link".equals(e.get("role"));
    return !Boolean.TRUE.equals(e.get("disabled"))&&!"submit".equals(e.get("type"))&&!name.isBlank()&&!RISK.matcher(name).find()
        &&(!APPLY.matcher(name).find()||link)&&(Set.of("button","a").contains(e.get("tag"))||Set.of("button","tab","link").contains(e.get("role")));
  }
}
