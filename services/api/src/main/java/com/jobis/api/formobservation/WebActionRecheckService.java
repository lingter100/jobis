package com.jobis.api.formobservation;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 만료된 쓰기 승인을 살리지 않고 현재 기기에 별도 읽기 권한만 발급한다. */
@Service
public class WebActionRecheckService {
  private final FormWorkspaceService work;private final PcQuestionService devices;private final InputJobService jobs;private final ObjectMapper json;
  public WebActionRecheckService(FormWorkspaceService work,PcQuestionService devices,InputJobService jobs,ObjectMapper json){this.work=work;this.devices=devices;this.jobs=jobs;this.json=json;}
  private Instant now(){return work.clock.instant();}
  private static void require(boolean condition,int status,String code){if(!condition)throw new FormWorkspaceService.Failure(status,code);}
  private void lock(long owner){work.enabled();require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),401,"AUTHENTICATION_REQUIRED");}
  private List<Map<String,Object>> rows(String sql,Object...args){return work.jdbc.query(sql,(r,n)->{
    var value=new org.springframework.jdbc.core.ColumnMapRowMapper().mapRow(r,n);
    for(String name:List.of("created_at","expires_at","completed_at"))value.put(name,r.getTimestamp(name));return value;},args);}
  private Map<String,Object> row(long owner,String id){var result=rows("SELECT * FROM automation_action_recheck WHERE id=? AND member_id=?",id,owner);require(!result.isEmpty(),404,"WEB_ACTION_RECHECK_NOT_FOUND");return result.getFirst();}
  private Map<String,Object> program(long owner,String job){var result=work.jdbc.queryForList("SELECT p.*,j.target_json FROM automation_action_program p JOIN automation_input_job j ON j.id=p.job_id WHERE p.job_id=? AND p.member_id=?",job,owner);require(!result.isEmpty(),404,"WEB_ACTION_PROGRAM_NOT_FOUND");return result.getFirst();}
  @SuppressWarnings("unchecked")
  private List<Map<String,Object>> expected(Map<String,Object> program){
    var values=new ArrayList<Map<String,Object>>();
    var applied=WebActionReadbackScope.applied((String)program.get("origin"),
        work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND state<>'prepared' ORDER BY sequence_no",program.get("id")),
        work.jdbc.queryForList("SELECT proof_json FROM automation_action_resume WHERE program_id=?",program.get("id")));
    for(var lease:applied){
      var bindings=lease.get("material_set_json")==null?(lease.get("material_ref")==null?List.<Map<String,Object>>of():List.of(Map.of("materialRef",lease.get("material_ref"),"sourceSha256",lease.get("material_hash")))):(List<Map<String,Object>>)FormObservationValidator.read((String)lease.get("material_set_json")).get("files");
      for(var binding:bindings)values.add(Map.of("operationId",lease.get("operation_id"),"elementRef",lease.get("element_ref"),"materialRef",binding.get("materialRef"),"sourceSha256",binding.get("sourceSha256"),"kind","upload".equals(lease.get("action_name"))?"file":"field"));
      for(var binding:WebActionFairyProtocol.recoveryBindings(lease))values.add(Map.of("operationId",lease.get("operation_id"),"elementRef",lease.get("element_ref"),"materialRef",binding.get("materialRef"),"sourceSha256",binding.get("sourceSha256"),"kind",binding.get("kind")));
    }
    return values;
  }
  private String snapshot(Map<String,Object> program,List<Map<String,Object>> expected){
    var value=new LinkedHashMap<String,Object>();value.put("programId",program.get("id"));value.put("scopeHash",program.get("material_scope_hash"));value.put("originalResultHash",program.get("result_hash"));value.put("expected",expected);
    value.put("actions",work.jdbc.queryForList("SELECT operation_id,plan_hash,result_hash,state FROM automation_action_lease WHERE program_id=? AND state<>'prepared' ORDER BY sequence_no",program.get("id")));return FormWorkspaceService.hash(value);
  }
  private boolean stopped(long owner,String job){return Set.of("needs_review","input_verified","expired","cancelled").contains(jobs.get(owner,job).get("state"));}
  private void expire(long owner){work.jdbc.update("UPDATE automation_action_recheck SET state='expired',completed_at=? WHERE member_id=? AND state IN ('queued','running') AND expires_at<=?",Timestamp.from(now()),owner,Timestamp.from(now()));}
  private Map<String,Object> view(Map<String,Object> row){
    var result=new LinkedHashMap<String,Object>();for(String key:List.of("id","state"))result.put(key,row.get(key));result.put("jobId",row.get("job_id"));
    result.put("requestedAt",((Timestamp)row.get("created_at")).toInstant().toString());result.put("expiresAt",((Timestamp)row.get("expires_at")).toInstant().toString());
    result.put("checkedAt",row.get("completed_at")==null?null:((Timestamp)row.get("completed_at")).toInstant().toString());result.put("readOnly",true);
    result.put("result",row.get("result_json")==null?null:FormObservationValidator.read((String)row.get("result_json")));return result;
  }
  public void decorate(long owner,String job,Map<String,Object> value){
    expire(owner);var p=program(owner,job);value.put("canRecheck",stopped(owner,job)&&!expected(p).isEmpty());
    var history=rows("SELECT * FROM automation_action_recheck WHERE member_id=? AND job_id=? ORDER BY created_at DESC,id DESC LIMIT 10",owner,job);
    value.put("recheck",history.isEmpty()?null:view(history.getFirst()));value.put("recheckHistory",history.stream().map(this::view).toList());
  }
  public Map<String,Object> request(long owner,String job,WebActionRecheckInput.Request input){
    require(String.valueOf(owner).equals(input.expectedOwnerId()),409,"ACCOUNT_CHANGED");
    return work.tx.execute(tx->{lock(owner);expire(owner);String requestHash=FormWorkspaceService.hash(Map.of("jobId",job,"id",input.id().toString(),"ownerId",owner));
      if(!work.jdbc.queryForList("SELECT id FROM automation_action_recheck WHERE id=?",input.id().toString()).isEmpty()){var prior=row(owner,input.id().toString());require(requestHash.equals(prior.get("request_hash")),409,"WEB_ACTION_RECHECK_CONFLICT");return view(prior);}
      var p=program(owner,job);var expected=expected(p);require(stopped(owner,job)&&!expected.isEmpty(),409,"WEB_ACTION_RECHECK_UNAVAILABLE");String device=(String)p.get("device_id");
      require(jobs.actionProgramSupported(owner,device),409,"WEB_ACTION_DEVICE_UPGRADE_REQUIRED");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_recheck WHERE member_id=? AND device_id=? AND state IN ('queued','running')",Integer.class,owner,device)==0,409,"WEB_ACTION_RECHECK_BUSY");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_recheck WHERE member_id=? AND created_at>?",Integer.class,owner,Timestamp.from(now().minusSeconds(3600)))<30,429,"WEB_ACTION_RECHECK_RATE_LIMITED");
      work.jdbc.update("INSERT INTO automation_action_recheck(id,program_id,job_id,member_id,device_id,request_hash,snapshot_hash,expected_json,state,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,'queued',?,?)",input.id().toString(),p.get("id"),job,owner,device,requestHash,snapshot(p,expected),FormWorkspaceService.json(Map.of("expected",expected)),Timestamp.from(now()),Timestamp.from(now().plusSeconds(600)));
      return view(row(owner,input.id().toString()));
    });
  }
  private void unchanged(Map<String,Object> row){var p=program(((Number)row.get("member_id")).longValue(),(String)row.get("job_id"));require(row.get("snapshot_hash").equals(snapshot(p,expected(p))),409,"WEB_ACTION_RECHECK_SOURCE_CHANGED");}
  private boolean writingBusy(String device){return work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job WHERE device_id=? AND state IN ('queued','observing','waiting_auth','awaiting_approval','input_queued','applying') AND expires_at>?",Integer.class,device,Timestamp.from(now()))>0;}
  public Map<String,Object> claim(String device,String credential){
    long owner=devices.activeOwner(device,credential);return work.tx.execute(tx->{lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");expire(owner);
      var answer=new LinkedHashMap<String,Object>();answer.put("recheck",null);
      if(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_recheck WHERE device_id=? AND state='running'",Integer.class,device)>0||writingBusy(device))return answer;
      var pending=rows("SELECT * FROM automation_action_recheck WHERE device_id=? AND member_id=? AND state='queued' ORDER BY created_at,id LIMIT 1",device,owner);if(pending.isEmpty())return answer;
      var r=pending.getFirst();unchanged(r);var p=program(owner,(String)r.get("job_id"));byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);String token=HexFormat.of().formatHex(bytes);
      work.jdbc.update("UPDATE automation_action_recheck SET state='running',lease_hash=? WHERE id=?",FormObservationValidator.hash(token),r.get("id"));
      var result=view(row(owner,(String)r.get("id")));result.put("programId",p.get("id"));result.put("ownerId",String.valueOf(owner));result.put("deviceId",device);result.put("origin",p.get("origin"));result.put("applicationUrl",FormObservationValidator.read((String)p.get("target_json")).get("applicationUrl"));result.put("leaseToken",token);result.put("snapshotHash",r.get("snapshot_hash"));result.put("expected",FormObservationValidator.read((String)r.get("expected_json")).get("expected"));answer.put("recheck",result);return answer;
    });
  }
  private Map<String,Object> leased(long owner,String device,String credential,String id,String token){lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");expire(owner);var r=row(owner,id);require(device.equals(r.get("device_id")),403,"WEB_ACTION_RECHECK_DEVICE_MISMATCH");require(Objects.equals(FormObservationValidator.hash(token),r.get("lease_hash")),409,"WEB_ACTION_RECHECK_LEASE_INVALID");return r;}
  public Map<String,Object> check(String device,String credential,String id,WebActionRecheckInput.Lease input){long owner=devices.activeOwner(device,credential);return work.tx.execute(tx->{var r=leased(owner,device,credential,id,input.leaseToken());require("running".equals(r.get("state")),409,"WEB_ACTION_RECHECK_INACTIVE");require(!writingBusy(device),409,"WEB_ACTION_RECHECK_BUSY");unchanged(r);return view(r);});}
  @SuppressWarnings("unchecked")
  public Map<String,Object> result(String device,String credential,String id,WebActionRecheckInput.Result input){
    long owner=devices.activeOwner(device,credential);var body=new LinkedHashMap<>(json.convertValue(input,Map.class));body.remove("leaseToken");String digest=FormWorkspaceService.hash(body);
    return work.tx.execute(tx->{var r=leased(owner,device,credential,id,input.leaseToken());
      if(r.get("result_hash")!=null){require(digest.equals(r.get("result_hash")),409,"WEB_ACTION_RECHECK_RESULT_CONFLICT");return view(r);}
      require("running".equals(r.get("state")),409,"WEB_ACTION_RECHECK_INACTIVE");unchanged(r);require(input.snapshotHash().equals(r.get("snapshot_hash")),422,"WEB_ACTION_RECHECK_SNAPSHOT_CHANGED");require((input.readback()==null)!=(input.errorCode()==null),422,"WEB_ACTION_RECHECK_RESULT_INVALID");
      var expected=(List<Map<String,Object>>)FormObservationValidator.read((String)r.get("expected_json")).get("expected");int verified=0;boolean complete=false;
      if(input.readback()!=null){require(!writingBusy(device),409,"WEB_ACTION_RECHECK_BUSY");var readback=input.readback();var entries=new ArrayList<Map<String,Object>>();for(var f:readback.fields())entries.add(json.convertValue(f,Map.class));for(var f:readback.files())entries.add(json.convertValue(f,Map.class));var seen=new HashSet<List<Object>>();
        for(var entry:entries){require(seen.add(List.of(entry.get("operationId"),entry.get("materialRef"))),422,"WEB_ACTION_RECHECK_DUPLICATE");
          var match=expected.stream().filter(e->Objects.equals(e.get("operationId"),entry.get("operationId"))&&Objects.equals(e.get("materialRef"),entry.get("materialRef"))&&Objects.equals(e.get("sourceSha256"),entry.get("sourceSha256"))).findFirst();require(match.isPresent(),422,"WEB_ACTION_RECHECK_EXPECTED_MISMATCH");boolean file="file".equals(match.get().get("kind"));require(file==entry.containsKey("verificationLevel"),422,"WEB_ACTION_RECHECK_KIND_MISMATCH");
          if(file){require(switch((String)entry.get("status")){case "bytes_match" -> "bytes".equals(entry.get("verificationLevel"));case "display_match" -> "display".equals(entry.get("verificationLevel"));case "mismatch" -> true;default -> "none".equals(entry.get("verificationLevel"));},422,"WEB_ACTION_RECHECK_RESULT_INVALID");}
          if(file?"bytes_match".equals(entry.get("status")):"exact_match".equals(entry.get("status")))verified++;
        }
        boolean allMatched=verified==expected.size()&&entries.size()==expected.size();require(!readback.status().equals("verified")||allMatched,422,"WEB_ACTION_RECHECK_INCOMPLETE");complete=allMatched&&readback.status().equals("verified");
      }
      String state=complete?"readback_verified":"needs_review";var result=new LinkedHashMap<String,Object>();result.put("status",state);result.put("scope","previously_authorized_materials");result.put("fieldsTotal",expected.size());result.put("fieldsVerified",verified);result.put("writeAttempted",false);result.put("submissionAuthorized",false);result.put("wholeFormComplete",false);result.put("errorCode",input.errorCode());if(input.readback()!=null)result.put("readback",json.convertValue(input.readback(),Map.class));
      work.jdbc.update("UPDATE automation_action_recheck SET state=?,result_hash=?,result_json=?,completed_at=? WHERE id=?",state,digest,FormWorkspaceService.json(result),Timestamp.from(now()),id);return view(row(owner,id));
    });
  }
  public Map<String,Object> cancel(long owner,String job,String id,String expectedOwner){require(String.valueOf(owner).equals(expectedOwner),409,"ACCOUNT_CHANGED");return work.tx.execute(tx->{lock(owner);var r=row(owner,id);require(job.equals(r.get("job_id")),404,"WEB_ACTION_RECHECK_NOT_FOUND");if(Set.of("queued","running").contains(r.get("state")))work.jdbc.update("UPDATE automation_action_recheck SET state='cancelled',completed_at=? WHERE id=?",Timestamp.from(now()),id);return view(row(owner,id));});}
}
