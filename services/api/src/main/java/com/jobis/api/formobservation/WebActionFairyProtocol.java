package com.jobis.api.formobservation;

import java.net.URI;
import java.util.*;
import java.util.regex.Pattern;

/** PC가 검증한 플랫폼 증거를 기존 단발 lease에 묶는다. 일반 교차 출처 쓰기는 허용하지 않는다. */
final class WebActionFairyProtocol {
  private WebActionFairyProtocol() {}
  private static void require(boolean ok) { if(!ok)throw new FormWorkspaceService.Failure(422,"WEB_ACTION_PROTOCOL_SCOPE_INVALID"); }
  record Target(String project,String step) {}
  static Target target(String value) {
    try {
      var u=URI.create(value);var match=Pattern.compile("^/application/application-forms/([1-9][0-9]{0,9})$").matcher(u.getRawPath());
      require("https".equals(u.getScheme())&&"kimm.fairy.im".equals(u.getHost())&&u.getPort()==-1&&u.getUserInfo()==null&&u.getFragment()==null&&match.matches()
          &&u.getRawQuery()!=null&&u.getRawQuery().matches("page=(?:0|[1-9]|1[0-9])"));
      return new Target(match.group(1),u.getRawQuery().substring(5));
    } catch(FormWorkspaceService.Failure e){throw e;}catch(RuntimeException e){throw new FormWorkspaceService.Failure(422,"WEB_ACTION_PROTOCOL_SCOPE_INVALID");}
  }
  static String issuedUrlHash(String value) {
    try {
      var u=URI.create(value);String host=u.getHost()==null?null:u.getHost().toLowerCase(Locale.ROOT);
      require("https".equals(u.getScheme())&&u.getUserInfo()==null&&u.getFragment()==null&&(u.getPort()==-1||u.getPort()==443)
          &&host!=null&&host.contains(".")&&host.matches("[A-Za-z0-9.-]+")&&!host.matches("[0-9.]+")
          &&!host.endsWith(".localhost")&&!host.endsWith(".local")&&!host.endsWith(".internal")
          &&u.getRawQuery()!=null&&!u.getRawQuery().isBlank());
      return FormObservationValidator.hash(value);
    }catch(FormWorkspaceService.Failure e){throw e;}catch(RuntimeException e){throw new FormWorkspaceService.Failure(422,"WEB_ACTION_PROTOCOL_SCOPE_INVALID");}
  }
  static void scope(String origin,String initialUrl,WebActionProgramInput.NetworkRequest request,WebActionProgramInput.RequestProof proof) {
    var p=proof.protocol();require("https://kimm.fairy.im".equals(origin)&&"fairy-step.v1".equals(p.adapter()));
    require(p.currentDomVerified()==null&&(p.recovery()==null||"fairy-prepared-draft-recovery.v1".equals(p.recovery().version())));
    var current=target(p.pageUrl());require(target(initialUrl).project().equals(current.project()));
    switch(p.stage()) {
      case "upload_metadata" -> require("POST".equals(request.method())&&"multipart/form-data".equals(request.contentType())&&request.sizeBytes()<8192
          &&request.url().equals("https://app.fairy.im/api/project/uploadStorage/"+current.project())&&"file_upload".equals(proof.effect())
          &&p.priorResponseSha256()==null&&p.issuedUrlSha256()==null&&p.fileReferenceSha256()==null);
      case "upload_bytes" -> require("PUT".equals(request.method())&&"file_upload".equals(proof.effect())
          &&p.priorResponseSha256()!=null&&p.fileReferenceSha256()!=null&&issuedUrlHash(request.url()).equals(p.issuedUrlSha256()));
      case "draft_save" -> require("POST".equals(request.method())&&"application/json".equals(request.contentType())
          &&request.url().equals("https://app.fairy.im/api/project/"+current.project()+"/"+current.step()+"/forms")
          &&"draft_save".equals(proof.effect())&&Boolean.TRUE.equals(proof.draftIntentVerified())
          &&p.principalSha256()!=null&&p.beforeFormSha256()!=null&&p.beforeFormSha256().equals(p.afterFormSha256())
          &&p.priorResponseSha256()==null&&p.issuedUrlSha256()==null&&p.fileReferenceSha256()==null);
      default -> require(false);
    }
  }
  static boolean stage(Map<String,Object> grant,String stage) {
    return grant.get("protocol") instanceof Map<?,?> p&&"fairy-step.v1".equals(p.get("adapter"))&&stage.equals(p.get("stage"));
  }
  static Map<String,Object> metadata(WebActionProgramInput.ProtocolProof p) {
    var value=new LinkedHashMap<String,Object>();value.put("adapter",p.adapter());value.put("stage",p.stage());value.put("pageUrlSha256",FormObservationValidator.hash(p.pageUrl()));value.put("fieldBindingSha256",p.fieldBindingSha256());
    for(var pair:List.of(new String[]{"principalSha256",p.principalSha256()},new String[]{"beforeFormSha256",p.beforeFormSha256()},new String[]{"afterFormSha256",p.afterFormSha256()},
        new String[]{"priorResponseSha256",p.priorResponseSha256()},new String[]{"issuedUrlSha256",p.issuedUrlSha256()},new String[]{"fileReferenceSha256",p.fileReferenceSha256()}))if(pair[1]!=null)value.put(pair[0],pair[1]);
    if(p.currentDomVerified()!=null)value.put("currentDomVerified",p.currentDomVerified());
    return value;
  }
  @SuppressWarnings("unchecked")
  static Map<String,Object> recovery(Map<String,Object> lease){
    if(!(lease.get("request_grants_json") instanceof String encoded))return null;
    for(var grant:(List<Map<String,Object>>)FormObservationValidator.read(encoded).getOrDefault("requests",List.of()))
      if((stage(grant,"draft_save")||WebActionMrsProtocol.stage(grant,"draft_save"))&&grant.get("recovery") instanceof Map<?,?> value)return (Map<String,Object>)value;
    return null;
  }
  @SuppressWarnings("unchecked")
  static List<Map<String,Object>> recoveryBindings(Map<String,Object> lease){
    var value=recovery(lease);return value==null?List.of():(List<Map<String,Object>>)value.get("entries");
  }
  static Map<String,Object> recoverySummary(Map<String,Object> lease){
    var value=recovery(lease);if(value==null)return null;var entries=recoveryBindings(lease);
    boolean mrs="mrs-prepared-draft-recovery.v1".equals(value.get("version"));
    return Map.of("version",value.get("version"),"priorJobId",value.get("priorJobId"),"recoverySha256",value.get("recoverySha256"),
        "restoredFields",entries.stream().filter(e->"field".equals(e.get("kind"))).count(),"restoredFiles",entries.stream().filter(e->"file".equals(e.get("kind"))).count(),
        "domInputs",mrs?entries.stream().filter(e->"field".equals(e.get("kind"))).count():0,"fileTransfers",0,"currentDomVerified",mrs&&Boolean.TRUE.equals(value.get("currentDomVerified")));
  }
}
