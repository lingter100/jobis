package com.jobis.api.formobservation;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

/** PC 응답은 출처를 스스로 주장하는 비공개 관찰이다. 검증 완료/전체 양식으로 승격하지 않는다. */
final class LgQuestionValidator {
  static void require(boolean value) { if(!value) throw new FormWorkspaceService.Failure(422,"LG_QUESTION_RESULT_INVALID"); }
  static Map<String,Object> obj(Object v) { require(v instanceof Map); return (Map<String,Object>)v; }
  static List<?> list(Object v,int min,int max) { require(v instanceof List);var a=(List<?>)v;require(a.size()>=min&&a.size()<=max);return a; }
  static String text(Object v,int min,int max) { require(v instanceof String);String s=(String)v;require(s.length()>=min&&s.length()<=max);return s; }
  static int integer(Object v,int min,int max) { require(v instanceof Number);double d=((Number)v).doubleValue();require(d>=min&&d<=max&&d==Math.floor(d));return (int)d; }
  static void keys(Map<String,Object> v,String... keys) { require(v.keySet().equals(Set.of(keys))); }
  static String notice(String url) {
    URI u=URI.create(url);
    require("https".equals(u.getScheme())&&"careers.lg.com".equals(u.getHost())&&u.getUserInfo()==null
      &&u.getPort()==-1&&u.getFragment()==null&&"/apply/detail".equals(u.getPath())
      &&u.getRawQuery()!=null&&u.getRawQuery().matches("id=[1-9][0-9]{0,9}"));
    return u.getRawQuery().substring(3);
  }
  static Map<String,Object> validate(byte[] raw,String request,String url,Instant issued,Instant now) {
    require(raw.length<=1_000_000);
    Map<String,Object> value;
    try {value=FormObservationValidator.read(new String(raw,StandardCharsets.UTF_8));}
    catch(RuntimeException e){throw new FormWorkspaceService.Failure(422,"LG_QUESTION_RESULT_INVALID");}
    keys(value,"contractVersion","requestId","noticeId","applicationUrl","observedAt","durationMs","coverage","sectors");
    require("lg-question-preview.v1".equals(value.get("contractVersion"))&&request.equals(value.get("requestId"))
      &&url.equals(value.get("applicationUrl"))&&notice(url).equals(value.get("noticeId"))
      &&"official_sector_previews_only".equals(value.get("coverage")));
    Instant observed;
    try {observed=Instant.parse(text(value.get("observedAt"),1,80));}catch(RuntimeException e){throw new FormWorkspaceService.Failure(422,"LG_QUESTION_RESULT_INVALID");}
    require(!observed.isBefore(issued.minusSeconds(30))&&!observed.isAfter(now.plusSeconds(30)));
    integer(value.get("durationMs"),0,600_000);
    var ids=new HashSet<String>();
    for(Object item:list(value.get("sectors"),1,100)){
      var s=obj(item);keys(s,"id","organization","job","location","status","reason","previewText","previewSha256","questions");
      String id=text(s.get("id"),1,10);require(id.matches("[1-9][0-9]{0,9}")&&ids.add(id));
      for(String field:List.of("organization","job","location"))text(s.get(field),0,2000);
      String status=text(s.get("status"),1,30),preview=text(s.get("previewText"),0,100_000);
      require(Set.of("observed","unparsed","unavailable","needs_auth","failed").contains(status));
      require(FormObservationValidator.hash(preview).equals(s.get("previewSha256")));
      var questions=list(s.get("questions"),0,100);int number=1,previousEnd=0;
      for(Object qraw:questions){var q=obj(qraw);keys(q,"order","text","start","end");
        require(integer(q.get("order"),1,100)==number++);String body=text(q.get("text"),1,100_000);
        int count=preview.codePointCount(0,preview.length()),start=integer(q.get("start"),0,count),end=integer(q.get("end"),0,count);
        require(start>=previousEnd&&end>start);previousEnd=end;
        require(preview.substring(preview.offsetByCodePoints(0,start),preview.offsetByCodePoints(0,end)).equals(body));
      }
      if(status.equals("observed"))require(!questions.isEmpty()&&!preview.isBlank()&&s.get("reason")==null);
      else {require(questions.isEmpty());
        if(status.equals("unparsed"))require(!preview.isBlank()&&"PREVIEW_FORMAT_UNRECOGNIZED".equals(s.get("reason")));
        else {require(preview.isEmpty());
          var reasons=switch(status){case "unavailable"->Set.of("PREVIEW_NOT_AVAILABLE","EMPTY_PREVIEW_NOT_PROOF_OF_ABSENCE");
            case "needs_auth"->Set.of("LOGIN_REQUIRED");default->Set.of("PREVIEW_REQUEST_FAILED","PREVIEW_TARGET_MISMATCH");};
          require(reasons.contains(s.get("reason")));}
      }
    }
    return value;
  }
}
