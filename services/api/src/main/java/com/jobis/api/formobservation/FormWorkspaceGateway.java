package com.jobis.api.formobservation;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** 주소는 서버 설정에서만 받는다. 브라우저가 runner 주소나 수집 URL을 주입하지 않는다. */
@Component
public class FormWorkspaceGateway {
  private final String ai, runner, token, formToken;
  private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
      // 내부 ASGI 서버가 h2c 업그레이드를 지원하지 않아 POST 본문이 유실되는 것을 방지한다.
      .version(HttpClient.Version.HTTP_1_1).followRedirects(HttpClient.Redirect.NEVER).build();
  public FormWorkspaceGateway(@Value("${FORM_WORKSPACE_AI_URL:http://ai:24482}") String ai,
      @Value("${FORM_WORKSPACE_RUNNER_URL:http://runner:24483}") String runner,
      @Value("${RUNNER_TOKEN:}") String token, @Value("${FORM_OBSERVATION_TOKEN:}") String formToken) {
    this.ai=ai;this.runner=runner;this.token=token;this.formToken=formToken;
  }
  static String safeModelRef(Object value) {
    return value instanceof String ref&&ref.matches("[A-Za-z0-9_.:/-]{1,200}")?ref:null;
  }
  static class ModelFailure extends FormWorkspaceService.Failure {
    final String modelRef;
    ModelFailure(int status,String code,String modelRef){super(status,code);this.modelRef=safeModelRef(modelRef);}
  }
  Map<String,Object> call(String base,String path,String auth,Map<String,Object> data,int limit) {
    if(auth!=null && auth.length()<32) throw new FormWorkspaceService.Failure(503,"FORM_WORKSPACE_NOT_CONFIGURED");
    try {
      var b=HttpRequest.newBuilder(URI.create(base+path)).timeout(Duration.ofSeconds(40));
      if(auth!=null)b.header("Authorization","Bearer "+auth);
      if(data==null)b.GET();else b.header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(FormObservationValidator.canonical(data)));
      var response=http.send(b.build(),HttpResponse.BodyHandlers.ofInputStream());
      try(var in=response.body()) {
        byte[] bytes=in.readNBytes(limit+1);
        if(bytes.length>limit)throw new FormWorkspaceService.Failure(502,"FORM_RESPONSE_TOO_LARGE");
        if(response.statusCode()!=200) {
          // 외부 오류 본문·URL·로그인 정보는 API 오류에 싣지 않는다.
          int code=response.statusCode();
          if("/internal/material-match/suggest".equals(path)||"/internal/source-record/suggest".equals(path)) {
            String safe=null;
            try {Object detail=FormObservationValidator.read(new String(bytes,StandardCharsets.UTF_8)).get("detail");
              if(code==422&&"MATERIAL_MODEL_CONTEXT_EXCEEDED".equals(detail)
                  ||code==503&&"MATERIAL_TOKENIZER_UNAVAILABLE".equals(detail)
                  ||code==413&&"MATERIAL_REQUEST_TOO_LARGE".equals(detail))safe=(String)detail;
            }catch(RuntimeException ignored){/* 제공자 오류의 원문은 전달하지 않는다. */}
            if(safe!=null)throw new ModelFailure(code,safe,response.headers().firstValue("X-Material-Model-Ref").orElse(null));
          }
          if(path.equals("/internal/material-match/suggest")||path.equals("/internal/material-set-match/suggest")||path.equals("/internal/source-record/suggest"))
            throw new ModelFailure(Set.of(404,409,422,429,503).contains(code)?code:502,"FORM_PROVIDER_UNAVAILABLE",response.headers().firstValue("X-Material-Model-Ref").orElse(null));
          throw new FormWorkspaceService.Failure(Set.of(404,409,422,429,503).contains(code)?code:502,"FORM_PROVIDER_UNAVAILABLE");
        }
        return FormObservationValidator.read(new String(bytes,StandardCharsets.UTF_8));
      }
    } catch(FormWorkspaceService.Failure e){throw e;}
    catch(InterruptedException e){Thread.currentThread().interrupt();throw new FormWorkspaceService.Failure(503,"FORM_PROVIDER_UNAVAILABLE");}
    catch(Exception e){throw new FormWorkspaceService.Failure(502,"FORM_PROVIDER_UNAVAILABLE");}
  }
  @SuppressWarnings("unchecked")
  public Map<String,Object> target(String posting,String position) {
    var result=materialTarget(posting,position);
    // 문항 PC 조회는 공개 HTTPS 대상을 허용한다. 기존 서버 runner는 호출 직전에 별도 제한한다.
    WebActionInput.origin((String)result.get("applicationUrl"),false);
    return result;
  }
  /** 자료 검토용 공개 대상 조회. 이 결과만으로 사이트 실행을 허용하지 않는다. */
  @SuppressWarnings("unchecked")
  public Map<String,Object> materialTarget(String posting,String position) {
    return actionTarget(posting,position).target();
  }
  public record ActionTarget(Map<String,Object> target,Map<String,Object> metadata) {}
  /** 공개 회사·공고·직무 설명만 분리한다. 기존 원문 대상 hash 계약은 바꾸지 않는다. */
  @SuppressWarnings("unchecked")
  public ActionTarget actionTarget(String posting,String position) {
    var p=call(ai,"/api/v1/job-postings/"+URLEncoder.encode(posting,StandardCharsets.UTF_8),null,null,8_000_000);
    var positions=(List<Map<String,Object>>)p.get("positions");
    var pos=positions.stream().filter(v->position.equals(v.get("id"))).findFirst()
        .orElseThrow(()->new FormWorkspaceService.Failure(422,"POSITION_NOT_IN_POSTING"));
    String url=(String)pos.get("applyUrl");if(url==null||url.isBlank())url=(String)p.get("applyUrl");
    try {
      var u=URI.create(url);String host=u.getHost()==null?null:u.getHost().toLowerCase(java.util.Locale.ROOT);
      if(!"https".equalsIgnoreCase(u.getScheme()) || host==null || u.getUserInfo()!=null || u.getFragment()!=null
          || (u.getPort()!=-1 && u.getPort()!=443) || !host.contains(".") || !host.matches("[A-Za-z0-9.-]+")
          || host.matches("[0-9.]+") || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal"))
        throw new IllegalArgumentException();
    } catch(Exception e){throw new FormWorkspaceService.Failure(422,"APPLICATION_URL_INVALID");}
    var metadata=new java.util.LinkedHashMap<String,Object>();metadata.put("company",p.get("companyName"));
    metadata.put("posting",p.get("title"));metadata.put("position",pos.get("name"));
    return new ActionTarget(Map.of("sourcePosting",posting,"sourcePosition",position,"applicationUrl",url,
        "title",p.get("title"),"positionName",pos.get("name")),metadata);
  }
  static void allowedUrl(String value) {
    try {
      var u=URI.create(value);String host=u.getHost();
      if(!"https".equals(u.getScheme())||u.getUserInfo()!=null||u.getFragment()!=null||u.getPort()!=-1&&u.getPort()!=443)
        throw new IllegalArgumentException();
      Map<String,Set<String>> sites=Map.of("careers.lg.com",Set.of("id"));
      if(!sites.containsKey(host))throw new IllegalArgumentException();
      if(u.getRawQuery()!=null) {
        var seen=new java.util.HashSet<String>();
        for(String param:u.getRawQuery().split("&",-1)) {
          var parts=param.split("=",-1);
          if(parts.length!=2||!sites.get(host).contains(parts[0])||!seen.add(parts[0])||!parts[1].matches("[A-Za-z0-9_-]{1,40}"))throw new IllegalArgumentException();
        }
      }
    } catch(Exception e){throw new FormWorkspaceService.Failure(422,"FORM_PLATFORM_NOT_SUPPORTED");}
  }
  public Map<String,Object> runner(String action,Map<String,Object> data){return call(runner,"/sessions/"+action,token,data,2_000_000);}
  public Map<String,Object> prepare(Map<String,Object> data){return call(ai,"/internal/session-form/prepare",formToken,data,2_000_000);}
  public Map<String,Object> suggestMaterials(Map<String,Object> data){
    if(FormObservationValidator.canonical(data).getBytes(StandardCharsets.UTF_8).length>300_000)
      throw new FormWorkspaceService.Failure(413,"MATERIAL_REQUEST_TOO_LARGE");
    return call(ai,"/internal/material-match/suggest",formToken,data,50_000);
  }
  public Map<String,Object> suggestMaterialSet(Map<String,Object> data){return call(ai,"/internal/material-set-match/suggest",formToken,data,50_000);}
  public Map<String,Object> suggestSourceRecords(Map<String,Object> data){
    if(FormObservationValidator.canonical(data).getBytes(StandardCharsets.UTF_8).length>300_000)throw new FormWorkspaceService.Failure(413,"MATERIAL_REQUEST_TOO_LARGE");
    return call(ai,"/internal/source-record/suggest",formToken,data,50_000);
  }
  public record ActionSuggestion(Map<String,Object> suggestion,String modelRef) {}
  public ActionSuggestion suggestQuestions(Map<String,Object> data,String pageOrigin) {
    if(formToken==null||formToken.length()<32)throw new FormWorkspaceService.Failure(503,"FORM_WORKSPACE_NOT_CONFIGURED");
    String origin=WebActionInput.origin(pageOrigin,true);
    try {
      var request=HttpRequest.newBuilder(URI.create(ai+"/internal/question-selection/suggest"))
          .timeout(Duration.ofSeconds(35)).header("Authorization","Bearer "+formToken)
          .header("Content-Type","application/json").header("X-Jobis-Page-Origin",origin)
          .POST(HttpRequest.BodyPublishers.ofString(FormObservationValidator.canonical(data))).build();
      var response=http.send(request,HttpResponse.BodyHandlers.ofInputStream());
      try(var in=response.body()) {
        byte[] bytes=in.readNBytes(32769);
        if(bytes.length>32768)throw new FormWorkspaceService.Failure(502,"QUESTION_RESPONSE_TOO_LARGE");
        String modelRef=safeModelRef(response.headers().firstValue("X-Question-Model-Ref").orElse(null));
        if(response.statusCode()!=200){
          String code="QUESTION_MODEL_UNAVAILABLE";
          try {Object detail=FormObservationValidator.read(new String(bytes,StandardCharsets.UTF_8)).get("detail");
            if(Set.of("QUESTION_MODEL_CONTEXT_EXCEEDED","QUESTION_TOKENIZER_UNAVAILABLE","QUESTION_MODEL_BUSY").contains(detail))code=(String)detail;
          }catch(RuntimeException ignored){/* 원문 오류는 전달하지 않는다. */}
          throw new ModelFailure(Set.of(422,429,503).contains(response.statusCode())?response.statusCode():502,code,modelRef);
        }
        var result=new java.util.LinkedHashMap<>(FormObservationValidator.read(new String(bytes,StandardCharsets.UTF_8)));
        String reported=safeModelRef(result.remove("model_ref"));
        if(modelRef==null||!modelRef.equals(reported))throw new FormWorkspaceService.Failure(502,"QUESTION_MODEL_REFERENCE_INVALID");
        return new ActionSuggestion(result,modelRef);
      }
    } catch(FormWorkspaceService.Failure e){throw e;}
    catch(InterruptedException e){Thread.currentThread().interrupt();throw new FormWorkspaceService.Failure(503,"QUESTION_MODEL_UNAVAILABLE");}
    catch(Exception e){throw new FormWorkspaceService.Failure(502,"QUESTION_MODEL_UNAVAILABLE");}
  }
  /** 페이지 출처는 검증한 origin만 전달한다. PC 기기 토큰·회원 ID·URL 경로는 넘기지 않는다. */
  public ActionSuggestion suggestAction(Map<String,Object> data,String pageOrigin) {
    if(formToken==null||formToken.length()<32)throw new FormWorkspaceService.Failure(503,"FORM_WORKSPACE_NOT_CONFIGURED");
    String origin=WebActionInput.origin(pageOrigin,true);
    try {
      var request=HttpRequest.newBuilder(URI.create(ai+"/internal/web-action/suggest"))
          .timeout(Duration.ofSeconds(35)).header("Authorization","Bearer "+formToken)
          .header("Content-Type","application/json").header("X-Jobis-Page-Origin",origin)
          .POST(HttpRequest.BodyPublishers.ofString(FormObservationValidator.canonical(data))).build();
      var response=http.send(request,HttpResponse.BodyHandlers.ofInputStream());
      try(var in=response.body()) {
        byte[] bytes=in.readNBytes(32769);
        if(bytes.length>32768)throw new FormWorkspaceService.Failure(502,"WEB_ACTION_RESPONSE_TOO_LARGE");
        if(response.statusCode()!=200){
          String code="WEB_ACTION_PROVIDER_UNAVAILABLE";
          try {Object detail=FormObservationValidator.read(new String(bytes,StandardCharsets.UTF_8)).get("detail");
            if(response.statusCode()==422&&"WEB_ACTION_MODEL_CONTEXT_EXCEEDED".equals(detail)||response.statusCode()==503&&"WEB_ACTION_TOKENIZER_UNAVAILABLE".equals(detail))code=(String)detail;
          }catch(RuntimeException ignored){/* 제공자 원문 오류를 사용자나 로그로 전달하지 않는다. */}
          throw new ModelFailure(Set.of(422,429,503).contains(response.statusCode())?response.statusCode():502,code,response.headers().firstValue("X-Web-Action-Model-Ref").orElse(null));
        }
        return new ActionSuggestion(FormObservationValidator.read(new String(bytes,StandardCharsets.UTF_8)),
            response.headers().firstValue("X-Web-Action-Model-Ref").orElse(null));
      }
    } catch(FormWorkspaceService.Failure e){throw e;}
    catch(InterruptedException e){Thread.currentThread().interrupt();throw new FormWorkspaceService.Failure(503,"WEB_ACTION_PROVIDER_UNAVAILABLE");}
    catch(Exception e){throw new FormWorkspaceService.Failure(502,"WEB_ACTION_PROVIDER_UNAVAILABLE");}
  }
}
