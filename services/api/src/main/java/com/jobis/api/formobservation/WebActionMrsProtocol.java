package com.jobis.api.formobservation;

import java.net.URI;
import java.util.Map;
import java.util.regex.Pattern;

/** 관찰 lease에 묶인 MRS 지원서의 첨부 전송과 단계별 임시저장만 허용한다. */
final class WebActionMrsProtocol {
  private static final String ORIGIN="https://wins21.recruiter.co.kr";
  private static final String API="https://api-mrs-apl.recruiter.co.kr";
  private WebActionMrsProtocol() {}
  private static void require(boolean ok){if(!ok)throw new FormWorkspaceService.Failure(422,"WEB_ACTION_PROTOCOL_SCOPE_INVALID");}
  record Target(String notice,String step) {}
  static Target target(String value){
    try{var u=URI.create(value);var path=Pattern.compile("^/v1/applicant/resume-form/([1-9][0-9]{0,9})$").matcher(u.getRawPath());
      require(ORIGIN.equals(u.getScheme()+"://"+u.getRawAuthority())&&u.getFragment()==null&&path.matches()&&
          u.getRawQuery()!=null&&u.getRawQuery().matches("step=[1-4]"));
      return new Target(path.group(1),u.getRawQuery().substring(5));
    }catch(FormWorkspaceService.Failure e){throw e;}catch(RuntimeException e){throw new FormWorkspaceService.Failure(422,"WEB_ACTION_PROTOCOL_SCOPE_INVALID");}
  }
  static void scope(String origin,String initialUrl,WebActionProgramInput.NetworkRequest request,WebActionProgramInput.RequestProof proof){
    var p=proof.protocol();require("mrs-step.v1".equals(p.adapter()));
    var current=pageScope(origin,initialUrl,p.pageUrl());
    require(p.recovery()==null||"draft_save".equals(p.stage())&&"mrs-prepared-draft-recovery.v1".equals(p.recovery().version())
        &&p.pageUrl().equals(p.recovery().pageUrl())&&"2".equals(current.step())&&Boolean.TRUE.equals(p.currentDomVerified()));
    require(p.recovery()!=null||p.currentDomVerified()==null);
    require(p.priorResponseSha256()==null&&p.issuedUrlSha256()==null&&p.fileReferenceSha256()==null);
    switch(p.stage()){
      case "upload_file" -> {String prefix=API+"/applicant/v1/attach-file/upload/resume?systemResumeItemSn=";
        require("POST".equals(request.method())&&"multipart/form-data".equals(request.contentType())&&request.sizeBytes()<=10487808&&
            "file_upload".equals(proof.effect())&&Boolean.FALSE.equals(proof.draftIntentVerified())&&p.principalSha256()==null&&p.beforeFormSha256()==null&&p.afterFormSha256()==null&&
            ("1".equals(current.step())&&request.url().equals(prefix+"117")||"2".equals(current.step())&&(request.url().equals(prefix+"143")||request.url().equals(prefix+"9001")||request.url().equals(prefix+"110802"))));}
      case "draft_save" -> require("PUT".equals(request.method())&&"application/json".equals(request.contentType())&&request.sizeBytes()<2000000&&
          request.url().equals(API+"/applicant/v1/resume/step"+current.step())&&"draft_save".equals(proof.effect())&&Boolean.TRUE.equals(proof.draftIntentVerified())&&
          p.principalSha256()!=null&&p.beforeFormSha256()!=null&&p.beforeFormSha256().equals(p.afterFormSha256()));
      default -> require(false);
    }
  }
  static boolean recoveryOrigin(String origin,String initialUrl){
    if(!ORIGIN.equals(origin))return false;
    try{var start=URI.create(initialUrl);require(ORIGIN.equals(start.getScheme()+"://"+start.getRawAuthority())&&start.getFragment()==null);
      if(start.getRawPath().startsWith("/v1/applicant/resume-form/"))target(initialUrl);
      else require(start.getRawPath().matches("/career/jobs/[1-9][0-9]{0,9}")&&start.getRawQuery()==null);return true;
    }catch(RuntimeException e){return false;}
  }
  static Target pageScope(String origin,String initialUrl,String pageUrl){
    require(recoveryOrigin(origin,initialUrl));var current=target(pageUrl);
    // 공개 공고 번호와 등록된 지원서 번호는 다르다. 현재 pageUrl은 기존 관찰 lease의 해시와 별도로 대조한다.
    try{var start=URI.create(initialUrl);require(ORIGIN.equals(start.getScheme()+"://"+start.getRawAuthority())&&start.getFragment()==null);
      if(start.getRawPath().startsWith("/v1/applicant/resume-form/"))require(target(initialUrl).notice().equals(current.notice()));
      else require(start.getRawPath().matches("/career/jobs/[1-9][0-9]{0,9}")&&start.getRawQuery()==null);
    }catch(FormWorkspaceService.Failure e){throw e;}catch(RuntimeException e){require(false);}
    return current;
  }
  static boolean stage(Map<String,Object> grant,String stage){
    return grant.get("protocol") instanceof Map<?,?> p&&"mrs-step.v1".equals(p.get("adapter"))&&stage.equals(p.get("stage"));
  }
  static boolean nextDraftIntent(WebActionProgramInput.RequestProof proof,String name){
    var p=proof.protocol();
    if(p==null||!"mrs-step.v1".equals(p.adapter())||!"draft_save".equals(p.stage())||!"다음".equals(name.trim()))return false;
    return Integer.parseInt(target(p.pageUrl()).step())<4;
  }
}
