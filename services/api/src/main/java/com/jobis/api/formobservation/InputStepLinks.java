package com.jobis.api.formobservation;

import java.util.*;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/** 공고 원본 URL은 유지하고, 검증된 이전 단계와 실행 URL만 별도로 묶는다. */
@Service
public class InputStepLinks {
  private final FormWorkspaceService work;
  private static final Pattern MRS=Pattern.compile("https://wins21\\.recruiter\\.co\\.kr/v1/applicant/resume-form/([1-9][0-9]{0,9})\\?step=([1-4])");
  public InputStepLinks(FormWorkspaceService work){this.work=work;}
  private static final Pattern FAIRY=Pattern.compile("https://kimm\\.fairy\\.im/application/application-forms/([1-9][0-9]{0,9})\\?page=(0|[1-9]|1[0-9])");
  static boolean fairyNext(String previous,String next,String sector){
    var a=FAIRY.matcher(previous==null?"":previous);var b=FAIRY.matcher(next==null?"":next);
    return a.matches()&&b.matches()&&a.group(1).equals(b.group(1))&&Integer.toString(Integer.parseInt(a.group(2))+1).equals(sector)&&Integer.parseInt(b.group(2))==Integer.parseInt(a.group(2))+1;
  }
  private static void require(boolean ok,String code){if(!ok)throw new FormWorkspaceService.Failure(409,code);}
  Map<String,Object> link(String job){
    var rows=work.jdbc.queryForList("SELECT * FROM automation_input_step_link WHERE job_id=?",job);
    return rows.isEmpty()?null:rows.getFirst();
  }
  String url(String job,String original){var link=link(job);return link==null?original:(String)link.get("execution_url");}
  Map<String,Object> continuation(String job){var link=link(job);return link==null?null:FormObservationValidator.read((String)link.get("proof_json"));}
  Map<String,Object> source(long owner,String draft){
    var rows=work.jdbc.queryForList("SELECT d.*,j.posting_id,j.position_id,j.target_hash,j.target_json FROM automation_draft_preparation d JOIN automation_input_job j ON j.id=d.input_job_id WHERE d.id=? AND d.member_id=?",draft,owner);
    if(rows.isEmpty())throw new FormWorkspaceService.Failure(404,"DRAFT_PREPARATION_NOT_FOUND");
    return rows.getFirst();
  }
  String originalUrl(Map<String,Object> source){return (String)FormObservationValidator.read((String)source.get("target_json")).get("applicationUrl");}
  Map<String,Object> proof(Map<String,Object> source){
    if(source.get("grant_hash")==null||source.get("result_hash")==null)return null;
    var prep=FormObservationValidator.read((String)source.get("preparation_json"));
    String previous=url((String)source.get("input_job_id"),originalUrl(source));
    var match=MRS.matcher(previous==null?"":previous);
    boolean fairy="fairy-step.v1".equals(prep.get("adapterId"));
    if(!fairy&&(!"mrs-step.v1".equals(prep.get("adapterId"))||!match.matches()||!match.group(2).equals(prep.get("sectorId"))||match.group(2).equals("4")))return null;
    var rechecks=work.jdbc.queryForList("SELECT id,state,result_json,result_hash,approval_hash,original_result_hash FROM automation_draft_recheck WHERE draft_id=? ORDER BY created_at DESC,id DESC LIMIT 1",source.get("id"));
    String nextUrl=null;
    String evidenceId="save",evidenceHash=(String)source.get("result_hash");
    if(!rechecks.isEmpty()){
      var latest=rechecks.getFirst();
      if(!Set.of("readback_verified","readback_reference_verified").contains(latest.get("state"))||latest.get("result_hash")==null||
          !source.get("grant_hash").equals(latest.get("approval_hash"))||!source.get("result_hash").equals(latest.get("original_result_hash")))return null;
      evidenceId=(String)latest.get("id");evidenceHash=(String)latest.get("result_hash");
      if(fairy){nextUrl=(String)FormObservationValidator.read((String)latest.get("result_json")).get("nextUrl");if(!fairyNext(previous,nextUrl,(String)prep.get("sectorId")))return null;}
    }else if(fairy||!Set.of("saved_verified","saved_reference_verified").contains(source.get("state")))return null;
    if(!fairy)nextUrl=previous.substring(0,previous.length()-1)+(Integer.parseInt(match.group(2))+1);
    var proof=new LinkedHashMap<String,Object>();proof.put("schema","verified-step.v1");proof.put("parentDraftId",source.get("id"));
    proof.put("applicationUrl",previous);proof.put("nextUrl",nextUrl);
    proof.put("approvalHash",source.get("grant_hash"));proof.put("originalResultHash",source.get("result_hash"));
    proof.put("evidenceId",evidenceId);proof.put("evidenceHash",evidenceHash);proof.put("preparation",prep);
    proof.put("approval",FormObservationValidator.read((String)source.get("grant_json")));return proof;
  }
  void check(String job,long owner){
    var saved=link(job);if(saved==null)return;
    var current=proof(source(owner,(String)saved.get("parent_draft_id")));
    require(current!=null&&saved.get("proof_hash").equals(FormWorkspaceService.hash(current)),"INPUT_STEP_SOURCE_CHANGED");
  }
  void page(String job,long owner,String observedUrl){
    var saved=link(job);if(saved==null)return;check(job,owner);
    require(saved.get("execution_url").equals(observedUrl),"INPUT_STEP_PAGE_MISMATCH");
  }
  Map<String,Object> next(long owner,String draft){
    var source=source(owner,draft);var proof=proof(source);
    var children=work.jdbc.queryForList("SELECT job_id FROM automation_input_step_link WHERE parent_draft_id=?",String.class,draft);
    var result=new LinkedHashMap<String,Object>();result.put("available",proof!=null&&children.isEmpty());
    result.put("jobId",children.isEmpty()?null:children.getFirst());
    String step=null;if(proof!=null){String next=(String)proof.get("nextUrl");var f=FAIRY.matcher(next);step=f.matches()?Integer.toString(Integer.parseInt(f.group(2))+1):next.substring(next.length()-1);}
    result.put("step",step);return result;
  }
}
