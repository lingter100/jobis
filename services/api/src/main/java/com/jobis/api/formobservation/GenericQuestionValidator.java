package com.jobis.api.formobservation;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

/** 로그인·답변 원문을 받지 않는 회원별 관찰. 완료·게시 증거로 사용하지 않는다. */
final class GenericQuestionValidator {
  private GenericQuestionValidator() {}
  static void require(boolean ok){if(!ok)throw new FormWorkspaceService.Failure(422,"GENERIC_QUESTION_RESULT_INVALID");}
  @SuppressWarnings("unchecked") static Map<String,Object> obj(Object value){require(value instanceof Map);return (Map<String,Object>)value;}
  static List<?> list(Object value,int max){require(value instanceof List);var result=(List<?>)value;require(result.size()<=max);return result;}
  static String text(Object value,int min,int max){require(value instanceof String);String s=(String)value;require(s.length()>=min&&s.length()<=max);return s;}
  static int integer(Object value,int max){require(value instanceof Number);double n=((Number)value).doubleValue();require(n>=0&&n<=max&&n==Math.floor(n));return (int)n;}
  static void keys(Map<String,Object> value,String... expected){require(value.keySet().equals(Set.of(expected)));}
  static Map<String,Object> validate(byte[] raw,String request,String url,Instant issued,Instant now){
    require(raw.length<=900000);Map<String,Object> value;
    try{value=FormObservationValidator.read(new String(raw,StandardCharsets.UTF_8));}
    catch(RuntimeException error){throw new FormWorkspaceService.Failure(422,"GENERIC_QUESTION_RESULT_INVALID");}
    keys(value,"contractVersion","requestId","applicationUrl","observedAt","durationMs","coverage","pages","unreadReasons","modelRef");
    require("generic-question-collection.v1".equals(value.get("contractVersion"))&&request.equals(value.get("requestId"))
        &&url.equals(value.get("applicationUrl"))&&"observed_pages_only".equals(value.get("coverage")));
    Instant observed;
    try{observed=Instant.parse(text(value.get("observedAt"),1,80));}catch(RuntimeException error){throw new FormWorkspaceService.Failure(422,"GENERIC_QUESTION_RESULT_INVALID");}
    require(!observed.isBefore(issued.minusSeconds(30))&&!observed.isAfter(now.plusSeconds(30)));
    integer(value.get("durationMs"),600000);
    // 직접 관찰한 페이지는 원래 지원 URL과 같은 출처만 저장한다. 다른 사이트 이동은 재확인 대상이다.
    String origin=WebActionInput.origin(url,false);Set<String> pageKeys=new HashSet<>();int total=0;
    for(Object rawPage:list(value.get("pages"),20)){
      var page=obj(rawPage);keys(page,"pageUrl","pageHash","questions");
      String pageUrl=text(page.get("pageUrl"),1,2048),hash=text(page.get("pageHash"),64,64);
      require(origin.equals(WebActionInput.pageOrigin(pageUrl))&&hash.matches("[a-f0-9]{64}")&&pageKeys.add(pageUrl+":"+hash));
      Set<String> refs=new HashSet<>();
      for(Object rawQuestion:list(page.get("questions"),100)){
        var question=obj(rawQuestion);keys(question,"fieldRef","text","maxLength","lengthUnit","required");
        String ref=text(question.get("fieldRef"),2,5);require(ref.matches("e[0-9]{1,4}")&&refs.add(ref));
        require(!text(question.get("text"),1,100000).isBlank());
        if(question.get("maxLength")!=null)integer(question.get("maxLength"),1000000);
        require(question.get("lengthUnit")==null||Set.of("UTF16","UTF8_BYTE","UNSUPPORTED_WORD").contains(question.get("lengthUnit")));
        require(question.get("maxLength")==null||question.get("lengthUnit")!=null);
        require(question.get("required")==null||question.get("required") instanceof Boolean);require(++total<=300);
      }
    }
    for(Object reason:list(value.get("unreadReasons"),30))require(text(reason,1,100).matches("[A-Z][A-Z0-9_]{0,99}"));
    require(value.get("modelRef")==null||FormWorkspaceGateway.safeModelRef(value.get("modelRef"))!=null);
    return value;
  }
}
