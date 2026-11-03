package com.jobis.api.formobservation;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 원래 쓰기 원장은 불변이다. 재조회는 승인 항목의 현재 값만 검사하며 새 쓰기를 허가하지 않는다. */
@Service
public class DraftRecheckService {
  private final FormWorkspaceService work;
  private final PcQuestionService devices;
  private final ObjectMapper json;
  private final InputStepLinks steps;
  public DraftRecheckService(FormWorkspaceService work,PcQuestionService devices,ObjectMapper json,InputStepLinks steps){this.work=work;this.devices=devices;this.json=json;this.steps=steps;}
  private Instant now(){return work.clock.instant();}
  private static void require(boolean ok,int status,String code){if(!ok)throw new FormWorkspaceService.Failure(status,code);}
  private Map<String,Object> map(Object v){return json.readValue(json.writeValueAsString(v),Map.class);}
  private void lock(long owner){work.enabled();require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),401,"AUTHENTICATION_REQUIRED");}
  private Map<String,Object> draft(long owner,String id){
    var rows=work.jdbc.queryForList("SELECT d.*,j.target_json FROM automation_draft_preparation d JOIN automation_input_job j ON d.input_job_id=j.id WHERE d.id=? AND d.member_id=?",id,owner);
    require(!rows.isEmpty(),404,"DRAFT_PREPARATION_NOT_FOUND");return rows.getFirst();
  }
  private List<Map<String,Object>> recheckRows(String sql,Object... args){
    return work.jdbc.query(sql,(r,n)->{
      var value=new org.springframework.jdbc.core.ColumnMapRowMapper().mapRow(r,n);
      // MySQL DATETIME의 getObject는 LocalDateTime, H2는 Timestamp다. JDBC의 명시적 변환을 사용한다.
      for(String column:List.of("created_at","completed_at","expires_at"))value.put(column,r.getTimestamp(column));
      return value;
    },args);
  }
  private Map<String,Object> row(long owner,String id){var rows=recheckRows("SELECT * FROM automation_draft_recheck WHERE id=? AND member_id=?",id,owner);require(!rows.isEmpty(),404,"DRAFT_RECHECK_NOT_FOUND");return rows.getFirst();}
  private boolean eligible(Map<String,Object> d){
    if(!Set.of("needs_review","saved_verified","saved_reference_verified").contains(d.get("state"))||d.get("grant_hash")==null||d.get("result_hash")==null)return false;
    var prep=FormObservationValidator.read((String)d.get("preparation_json"));var result=FormObservationValidator.read((String)d.get("result_json"));
    return Set.of("mrs-step.v1","fairy-step.v1").contains(prep.get("adapterId"))&&Boolean.TRUE.equals(result.get("writeAttempted"));
  }
  private void expire(long owner){work.jdbc.update("UPDATE automation_draft_recheck SET state='expired',completed_at=? WHERE member_id=? AND state IN ('queued','running') AND expires_at<=?",Timestamp.from(now()),owner,Timestamp.from(now()));}
  private Map<String,Object> view(Map<String,Object> r){
    var v=new LinkedHashMap<String,Object>();for(String key:List.of("id","state"))v.put(key,r.get(key));
    v.put("draftId",r.get("draft_id"));v.put("requestedAt",((Timestamp)r.get("created_at")).toInstant().toString());
    v.put("expiresAt",((Timestamp)r.get("expires_at")).toInstant().toString());v.put("checkedAt",r.get("completed_at")==null?null:((Timestamp)r.get("completed_at")).toInstant().toString());
    v.put("result",r.get("result_json")==null?null:FormObservationValidator.read((String)r.get("result_json")));v.put("readOnly",true);return v;
  }
  /** 기존 result/state는 보존하고 화면에 필요한 최신 판정을 별도로 반환한다. */
  public void decorate(long owner,String id,Map<String,Object> value){
    expire(owner);var d=draft(owner,id);value.put("canRecheck",eligible(d));value.put("executionState",value.get("state"));
    var rows=recheckRows("SELECT * FROM automation_draft_recheck WHERE draft_id=? AND member_id=? ORDER BY created_at DESC,id DESC LIMIT 10",id,owner);
    value.put("recheckHistory",rows.stream().map(this::view).toList());value.put("recheck",rows.isEmpty()?null:view(rows.getFirst()));
    if(!rows.isEmpty()&&Set.of("readback_verified","readback_reference_verified").contains(rows.getFirst().get("state"))){value.put("state",rows.getFirst().get("state"));value.put("savedInSite",true);}
    else if(!rows.isEmpty()&&"needs_review".equals(rows.getFirst().get("state"))){value.put("state","needs_review");value.put("savedInSite",false);}
  }
  public Map<String,Object> request(long owner,String draftId,DraftRecheckInput.Request input){
    require(String.valueOf(owner).equals(input.expectedOwnerId()),409,"ACCOUNT_CHANGED");
    return work.tx.execute(tx->{lock(owner);expire(owner);var d=draft(owner,draftId);String hash=FormWorkspaceService.hash(Map.of("draftId",draftId,"input",map(input)));
      if(!work.jdbc.queryForList("SELECT id FROM automation_draft_recheck WHERE id=?",input.id().toString()).isEmpty()){
        var prior=row(owner,input.id().toString());require(prior.get("request_hash").equals(hash),409,"DRAFT_RECHECK_CONFLICT");return view(prior);
      }
      require(eligible(d),409,"DRAFT_RECHECK_UNAVAILABLE");require(input.approvalHash().equals(d.get("grant_hash")),409,"DRAFT_APPROVAL_CHANGED");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_device WHERE device_id=? AND member_id=? AND state='active' AND expires_at>?",Integer.class,d.get("device_id"),owner,Timestamp.from(now()))==1,409,"DRAFT_DEVICE_INACTIVE");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_draft_recheck WHERE member_id=? AND device_id=? AND state IN ('queued','running')",Integer.class,owner,d.get("device_id"))==0,409,"DRAFT_RECHECK_BUSY");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_draft_recheck WHERE member_id=? AND created_at>?",Integer.class,owner,Timestamp.from(now().minusSeconds(3600)))<30,429,"DRAFT_RECHECK_RATE_LIMITED");
      work.jdbc.update("INSERT INTO automation_draft_recheck(id,draft_id,member_id,device_id,request_hash,approval_hash,original_result_hash,state,created_at,expires_at) VALUES(?,?,?,?,?,?,?,'queued',?,?)",
        input.id().toString(),draftId,owner,d.get("device_id"),hash,d.get("grant_hash"),d.get("result_hash"),Timestamp.from(now()),Timestamp.from(now().plusSeconds(600)));
      return view(row(owner,input.id().toString()));
    });
  }
  private void bound(Map<String,Object> r,Map<String,Object> d){require(r.get("approval_hash").equals(d.get("grant_hash"))&&r.get("original_result_hash").equals(d.get("result_hash")),409,"DRAFT_RECHECK_SOURCE_CHANGED");}
  public Map<String,Object> claim(String device,String credential){
    long owner=devices.activeOwner(device,credential);return work.tx.execute(tx->{lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");expire(owner);
      var answer=new LinkedHashMap<String,Object>();answer.put("recheck",null);
      if(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_draft_recheck WHERE device_id=? AND state='running'",Integer.class,device)>0||
        work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job WHERE device_id=? AND state IN ('observing','waiting_auth','awaiting_approval','input_queued','applying') AND expires_at>?",Integer.class,device,Timestamp.from(now()))>0||
        work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_draft_preparation WHERE device_id=? AND state IN ('approved','consumed') AND expires_at>?",Integer.class,device,Timestamp.from(now()))>0)return answer;
      var pending=recheckRows("SELECT * FROM automation_draft_recheck WHERE member_id=? AND device_id=? AND state='queued' ORDER BY created_at,id LIMIT 1",owner,device);
      if(pending.isEmpty())return answer;var r=pending.getFirst();var d=draft(owner,(String)r.get("draft_id"));bound(r,d);
      byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);String token=HexFormat.of().formatHex(bytes);
      work.jdbc.update("UPDATE automation_draft_recheck SET state='running',lease_hash=? WHERE id=?",FormObservationValidator.hash(token),r.get("id"));
      var v=view(row(owner,(String)r.get("id")));v.put("ownerId",String.valueOf(owner));v.put("deviceId",device);v.put("leaseToken",token);v.put("approvalHash",d.get("grant_hash"));
      v.put("approval",FormObservationValidator.read((String)d.get("grant_json")));v.put("preparation",FormObservationValidator.read((String)d.get("preparation_json")));
      v.put("applicationUrl",steps.url((String)d.get("input_job_id"),(String)FormObservationValidator.read((String)d.get("target_json")).get("applicationUrl")));answer.put("recheck",v);return answer;
    });
  }
  private Map<String,Object> leased(long owner,String device,String credential,String id,String token){lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");expire(owner);var r=row(owner,id);
    require(r.get("device_id").equals(device),403,"DRAFT_DEVICE_MISMATCH");require(Objects.equals(r.get("lease_hash"),FormObservationValidator.hash(token)),409,"DRAFT_RECHECK_LEASE_INVALID");return r;}
  public Map<String,Object> check(String device,String credential,String id,DraftRecheckInput.Lease input){long owner=devices.activeOwner(device,credential);return work.tx.execute(tx->{var r=leased(owner,device,credential,id,input.leaseToken());require("running".equals(r.get("state")),409,"DRAFT_RECHECK_INACTIVE");bound(r,draft(owner,(String)r.get("draft_id")));return view(r);});}
  public Map<String,Object> result(String device,String credential,String id,DraftRecheckInput.Result input){
    long owner=devices.activeOwner(device,credential);var body=map(input);body.remove("leaseToken");if(input.nextUrl()==null)body.remove("nextUrl");String hash=FormWorkspaceService.hash(body);
    return work.tx.execute(tx->{var r=leased(owner,device,credential,id,input.leaseToken());
      if(r.get("result_hash")!=null){require(r.get("result_hash").equals(hash),409,"DRAFT_RECHECK_RESULT_CONFLICT");return view(r);}
      require("running".equals(r.get("state")),409,"DRAFT_RECHECK_INACTIVE");var d=draft(owner,(String)r.get("draft_id"));bound(r,d);require(input.approvalHash().equals(r.get("approval_hash")),422,"DRAFT_RECHECK_APPROVAL_MISMATCH");
      require((input.observation()==null)!=(input.errorCode()==null),422,"DRAFT_RECHECK_RESULT_INVALID");
      if(input.nextUrl()!=null){
        var prep=FormObservationValidator.read((String)d.get("preparation_json"));
        String previous=steps.url((String)d.get("input_job_id"),(String)FormObservationValidator.read((String)d.get("target_json")).get("applicationUrl"));
        require(input.observation()!=null&&input.errorCode()==null&&"fairy-step.v1".equals(prep.get("adapterId"))&&InputStepLinks.fairyNext(previous,input.nextUrl(),(String)prep.get("sectorId")),422,"DRAFT_RECHECK_NEXT_INVALID");
      }
      var grant=FormObservationValidator.read((String)d.get("grant_json"));var expected=json.convertValue(grant.get("after"),DraftApprovalInput.Manifest.class);
      int count=0;String reason=input.errorCode();boolean formMatches=false;
      if(input.observation()!=null){var actual=input.observation();var fields=new HashMap<String,DraftApprovalInput.Field>();
        for(var f:actual.fields())require(fields.put(f.key(),f)==null,422,"DRAFT_RECHECK_FIELDS_INVALID");
        require(fields.keySet().equals(new HashSet<>(expected.fields().stream().map(DraftApprovalInput.Field::key).toList())),422,"DRAFT_RECHECK_FIELDS_INVALID");
        for(var f:expected.fields()){var a=fields.get(f.key());require(f.kind().equals(a.kind())&&("TEXT".equals(a.kind())?a.size()==null:a.size()!=null),422,"DRAFT_RECHECK_FIELDS_INVALID");if(f.equals(a))count++;}
        if(!expected.principalSha256().equals(actual.principalSha256())||!expected.targetSha256().equals(actual.targetSha256())){reason="PC_DRAFT_RECHECK_IDENTITY_CHANGED";count=0;}
        else if(count!=expected.fields().size())reason="PC_DRAFT_RECHECK_VALUE_DIFFERS";
        formMatches=expected.formSha256().equals(actual.formSha256());
      }
      boolean reference=expected.fields().stream().anyMatch(f->"FILE_REFERENCE".equals(f.kind()));
      String state=reason==null?(reference?"readback_reference_verified":"readback_verified"):"needs_review";
      var result=new LinkedHashMap<String,Object>();result.put("status",state);result.put("reason",reason);result.put("fieldsVerified",count);result.put("fieldsTotal",expected.fields().size());
      if(reason==null&&input.nextUrl()!=null)result.put("nextUrl",input.nextUrl());
      result.put("scope","approved_fields");result.put("fileVerification",reference?"server_reference":"not_applicable");result.put("formMatchesOriginal",formMatches);result.put("writeAttempted",false);result.put("submissionAuthorized",false);result.put("approvalHash",r.get("approval_hash"));
      work.jdbc.update("UPDATE automation_draft_recheck SET state=?,result_json=?,result_hash=?,completed_at=? WHERE id=?",state,FormWorkspaceService.json(result),hash,Timestamp.from(now()),id);return view(row(owner,id));
    });
  }
  public Map<String,Object> cancel(long owner,String draftId,String id,String expected){require(String.valueOf(owner).equals(expected),409,"ACCOUNT_CHANGED");return work.tx.execute(tx->{lock(owner);var r=row(owner,id);require(r.get("draft_id").equals(draftId),404,"DRAFT_RECHECK_NOT_FOUND");if(Set.of("queued","running").contains(r.get("state")))work.jdbc.update("UPDATE automation_draft_recheck SET state='cancelled',completed_at=? WHERE id=?",Timestamp.from(now()),id);return view(row(owner,id));});}
}
