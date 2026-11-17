package com.jobis.api.formobservation;

import static com.jobis.api.formobservation.InputJobInput.*;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 한 PC의 살아 있는 관찰 세션에만 입력을 지시한다. 중단된 쓰기는 재임대하지 않는다. */
@Service
public class InputJobService {
  private final FormWorkspaceService work;
  private final PcQuestionService devices;
  private final InputApprovalService approvals;
  private final ObjectMapper json;
  private final InputStepLinks steps;
  @org.springframework.beans.factory.annotation.Value("${WEB_ACTION_PROGRAM_ENABLED:false}")
  private boolean webActionProgramEnabled;
  private static final Set<String> ACTIVE=Set.of("queued","observing","waiting_auth","awaiting_approval","input_queued","applying");
  private static final Set<String> CLOSED=Set.of("cancelled","submitted");
  private static final Set<String> WRITING=Set.of("input_queued","applying");
  public InputJobService(FormWorkspaceService work,PcQuestionService devices,InputApprovalService approvals,ObjectMapper json,InputStepLinks steps) {
    this.work=work;this.devices=devices;this.approvals=approvals;this.json=json;this.steps=steps;
  }
  private Instant now() { return work.clock.instant(); }
  private static void require(boolean ok,int status,String code) { if(!ok)throw new FormWorkspaceService.Failure(status,code); }
  private String canonical(Object value) { return FormWorkspaceService.json(json.convertValue(value,Map.class)); }
  private static String hash(String value) { return FormObservationValidator.hash(value); }
  private void lock(long owner) {
    require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),401,"AUTHENTICATION_REQUIRED");
  }
  private void owner(long owner,String expected) { require(String.valueOf(owner).equals(expected),409,"ACCOUNT_CHANGED"); }
  private long deviceOwner(String device,String credential) { return work.tx.execute(tx->devices.activeOwner(device,credential)); }
  private void device(long owner,String id) {
    require(!work.jdbc.queryForList("SELECT device_id FROM pc_question_device WHERE device_id=? AND member_id=? AND state='active' AND expires_at>? FOR UPDATE",id,owner,Timestamp.from(now())).isEmpty(),409,"PC_DEVICE_REVOKED_OR_EXPIRED");
  }
  record Row(String id,long owner,String device,String requestHash,String posting,String position,Map<String,Object> target,
      String targetHash,String state,String observation,String approval,String leaseHash,Instant leaseUntil,
      String result,String resultHash,String error,Instant expires) {}
  private Row row(long owner,String id) {
    var rows=work.jdbc.query("SELECT * FROM automation_input_job WHERE id=? AND member_id=?",(r,n)->new Row(r.getString("id"),r.getLong("member_id"),r.getString("device_id"),
        r.getString("request_hash"),r.getString("posting_id"),r.getString("position_id"),FormObservationValidator.read(r.getString("target_json")),r.getString("target_hash"),
        r.getString("state"),r.getString("observation_id"),r.getString("approval_id"),r.getString("lease_hash"),r.getTimestamp("lease_until")==null?null:r.getTimestamp("lease_until").toInstant(),
        r.getString("result_json"),r.getString("result_hash"),r.getString("error_code"),r.getTimestamp("expires_at").toInstant()),id,owner);
    require(!rows.isEmpty(),404,"INPUT_JOB_NOT_FOUND");return rows.getFirst();
  }
  private void state(Row row,String state,String error) {
    work.jdbc.update("UPDATE automation_input_job SET state=?,error_code=?,updated_at=? WHERE id=?",state,error,Timestamp.from(now()),row.id);
  }
  private void revoke(Row row) {
    if(row.approval!=null)work.jdbc.update("UPDATE automation_input_approval SET state='revoked',revoked_at=? WHERE id=? AND state='active'",Timestamp.from(now()),row.approval);
  }
  private Row expire(Row row) {
    if(ACTIVE.contains(row.state) && (!now().isBefore(row.expires) || row.leaseUntil!=null&&!now().isBefore(row.leaseUntil))) {
      revoke(row);state(row,WRITING.contains(row.state)?"needs_review":"expired",WRITING.contains(row.state)?"PC_INPUT_INTERRUPTED":"PC_INPUT_SESSION_EXPIRED");
      return row(row.owner,row.id);
    }
    return row;
  }
  private Map<String,Object> view(Row row) {
    var value=new LinkedHashMap<String,Object>();
    value.put("id",row.id);value.put("ownerId",String.valueOf(row.owner));value.put("deviceId",row.device);
    value.put("postingId",row.posting);value.put("positionId",row.position);value.put("applicationUrl",steps.url(row.id,(String)row.target.get("applicationUrl")));
    value.put("continuation",steps.continuation(row.id));
    value.put("state",row.state);value.put("observationId",row.observation);value.put("approvalId",row.approval);
    value.put("expiresAt",row.expires.toString());value.put("errorCode",row.error);
    value.put("result",row.result==null?null:FormObservationValidator.read(row.result));
    value.put("rounds",rounds(row.id));
    value.put("persisted",false);value.put("submissionAuthorized",false);
    if(webActionProgramEnabled) {
      var programs=work.jdbc.queryForList("SELECT id,result_hash FROM automation_action_program WHERE job_id=? AND member_id=?",row.id,row.owner);
      if(!programs.isEmpty()) {
        var program=programs.getFirst();value.put("executionMode","generic-action.v1");value.put("actionProgram",Map.of("id",program.get("id")));
        if("needs_review".equals(row.state)&&program.get("result_hash")==null) {
          // 재개 후 새 결과가 거절되거나 도착하지 않았으면 이전 completion/readback을 현재 결과로 재사용하지 않는다.
          // 조회 투영만 바꾸며 원래 result_json과 단발 행동 원장은 그대로 보존한다.
          if(value.get("result")!=null)value.put("previousResult",value.get("result"));
          value.put("result",unacceptedActionResult(row,(String)program.get("id")));
        }
      }
    }
    return value;
  }
  private Map<String,Object> unacceptedActionResult(Row row,String program) {
    var confirmed=new ArrayList<Map<String,Object>>();var unconfirmed=new ArrayList<Map<String,Object>>();
    for(var lease:work.jdbc.queryForList("SELECT operation_id,element_ref,action_name,material_ref,state,result_hash FROM automation_action_lease WHERE program_id=? ORDER BY sequence_no",program)) {
      boolean verified="verified".equals(lease.get("state"))&&lease.get("result_hash")!=null;
      if(!verified&&!Set.of("issued","needs_review").contains(lease.get("state")))continue;
      var item=new LinkedHashMap<String,Object>();item.put("operationId",lease.get("operation_id"));item.put("fieldRef",lease.get("element_ref"));
      item.put("action",lease.get("action_name"));item.put("materialRef",lease.get("material_ref"));item.put("verified",verified);
      if(verified)confirmed.add(item);else{item.put("state",lease.get("state"));unconfirmed.add(item);}
    }
    var result=new LinkedHashMap<String,Object>();result.put("status","needs_review");result.put("latestResultAccepted",false);
    result.put("evidenceSource","action_ledger");result.put("errorCode",row.error);result.put("receipts",confirmed);result.put("unconfirmedActions",unconfirmed);
    result.put("persisted",false);result.put("submissionAuthorized",false);
    if(row.result!=null){var old=FormObservationValidator.read(row.result);for(String key:List.of("modelTrace","modelTraceTruncated"))if(old.containsKey(key))result.put(key,old.get(key));}
    return result;
  }
  private List<Map<String,Object>> rounds(String job) {
    return work.jdbc.query("SELECT * FROM automation_input_round WHERE job_id=? ORDER BY sequence_no",(r,n)->{
      var value=new LinkedHashMap<String,Object>();value.put("sequence",r.getInt("sequence_no"));
      value.put("observationId",r.getString("observation_id"));value.put("approvalId",r.getString("approval_id"));
      value.put("state",r.getString("state"));value.put("nextObservationId",r.getString("next_observation_id"));
      value.put("result",r.getString("receipts_json")==null?null:FormObservationValidator.read(r.getString("receipts_json")));
      return (Map<String,Object>)value;
    },job);
  }
  public Map<String,Object> create(long owner,Create input) {
    owner(owner,input.expectedOwnerId());
    return createWithTarget(owner,input,work.gateway.materialTarget(input.postingId(),input.positionId()));
  }
  /**
   * 자동 입력 작업의 승인 유효 시간(초). 생성·갱신 시각부터 센다. 20분으로는 여러 단계 지원서를 끝낼 수 없어 60분으로 늘렸다
   * (ADR-0172, 2026-11-14 윈스: 2단계까지 71개 동작에 19분).
   */
  static final long APPROVAL_SECONDS=3600;
  Map<String,Object> createWithTarget(long owner,Create input,Map<String,Object> target) {
    owner(owner,input.expectedOwnerId());String digest=hash(canonical(input));
    return work.tx.execute(tx->{
      lock(owner);device(owner,input.deviceId().toString());
      if(!work.jdbc.queryForList("SELECT id FROM automation_input_job WHERE id=?",String.class,input.id().toString()).isEmpty()) {
        var prior=row(owner,input.id().toString());require(prior.requestHash.equals(digest),409,"INPUT_JOB_CONFLICT");return view(expire(prior));
      }
      for(var id:work.jdbc.queryForList("SELECT id FROM automation_input_job WHERE member_id=? AND device_id=? AND state IN ('queued','observing','waiting_auth','awaiting_approval','input_queued','applying')",String.class,owner,input.deviceId().toString()))
        require(!ACTIVE.contains(expire(row(owner,id)).state),409,"INPUT_DEVICE_BUSY");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_job WHERE device_id=? AND expires_at>? AND state IN ('running','waiting_auth')",Integer.class,input.deviceId().toString(),Timestamp.from(now()))==0,409,"INPUT_DEVICE_BUSY");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job WHERE member_id=? AND created_at>?",Integer.class,owner,Timestamp.from(now().minusSeconds(3600)))<30,429,"INPUT_JOB_RATE_LIMITED");
      work.jdbc.update("INSERT INTO automation_input_job(id,member_id,device_id,request_hash,posting_id,position_id,target_json,target_hash,state,created_at,updated_at,expires_at) VALUES(?,?,?,?,?,?,?,?,'queued',?,?,?)",
          input.id().toString(),owner,input.deviceId().toString(),digest,input.postingId(),input.positionId(),FormWorkspaceService.json(target),FormWorkspaceService.hash(target),Timestamp.from(now()),Timestamp.from(now()),Timestamp.from(now().plusSeconds(APPROVAL_SECONDS)));
      return view(row(owner,input.id().toString()));
    });
  }
  public Map<String,Object> get(long owner,String id) { return work.tx.execute(tx->{lock(owner);return view(expire(row(owner,id)));}); }
  public List<Map<String,Object>> list(long owner) {
    return work.tx.execute(tx->{lock(owner);return work.jdbc.queryForList("SELECT id FROM automation_input_job WHERE member_id=? ORDER BY CASE WHEN state IN ('queued','observing','waiting_auth','awaiting_approval','input_queued','applying') THEN 0 ELSE 1 END,created_at DESC LIMIT 20",String.class,owner).stream().map(id->view(expire(row(owner,id)))).toList();});
  }
  public Map<String,Object> cancel(long owner,String id,String expected) {
    owner(owner,expected);return work.tx.execute(tx->{lock(owner);var row=expire(row(owner,id));
      if(ACTIVE.contains(row.state)) { revoke(row);state(row,WRITING.contains(row.state)?"needs_review":"cancelled",WRITING.contains(row.state)?"PC_INPUT_CANCELLED_CHECK_REQUIRED":null); }
      return view(row(owner,id));});
  }
  /**
   * 끝난 작업을 사용자가 닫는다(2026-11-17). 취소는 실행 중인 작업만 바꾸므로, 끝난 작업은 지원중 목록에서 내릴 방법이 없었다.
   * submitted는 사용자가 채용 사이트에서 직접 제출했다고 표시한 것이다. 서비스가 제출을 확인했다는 뜻이 아니며 입력 기록은 그대로 둔다.
   * 실행 중인 작업은 닫지 않는다. 먼저 취소해야 한다.
   */
  public Map<String,Object> close(long owner,String id,InputJobInput.Close input) {
    owner(owner,input.expectedOwnerId());return work.tx.execute(tx->{lock(owner);var row=expire(row(owner,id));
      require(!ACTIVE.contains(row.state),409,"INPUT_JOB_STILL_RUNNING");
      if(!CLOSED.contains(row.state)) { revoke(row);state(row,"submitted".equals(input.outcome())?"submitted":"cancelled",null); }
      return view(row(owner,id));});
  }
  public Map<String,Object> claim(String device,String credential) {
    return claim(device,credential,false);
  }
  public Map<String,Object> claim(String device,String credential,boolean supportsGeneric) {
    long owner=deviceOwner(device,credential);
    return work.tx.execute(tx->{lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");
        devices.advertiseGeneric(device,supportsGeneric);
      var result=new LinkedHashMap<String,Object>();result.put("job",null);
      for(String id:work.jdbc.queryForList("SELECT id FROM automation_input_job WHERE device_id=? AND member_id=? AND state IN ('queued','observing','waiting_auth','awaiting_approval','input_queued','applying') ORDER BY created_at",String.class,device,owner)) {
        var row=expire(row(owner,id));if(!ACTIVE.contains(row.state))continue;
          if(webActionProgramEnabled&&!supportsGeneric&&work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_program WHERE job_id=?",Integer.class,id)>0)return result;
        if(!row.state.equals("queued"))return result;
        byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);String token=HexFormat.of().formatHex(bytes);
        work.jdbc.update("UPDATE automation_input_job SET state='observing',lease_hash=?,lease_until=?,updated_at=? WHERE id=?",hash(token),Timestamp.from(now().plusSeconds(60)),Timestamp.from(now()),id);
        var claimed=new LinkedHashMap<>(view(row(owner,id)));claimed.put("leaseToken",token);result.put("job",claimed);return result;
      }
      return result;});
  }
  private Row leased(long owner,String device,String credential,String id,String token) {
    lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");var row=expire(row(owner,id));
    require(row.device.equals(device),403,"INPUT_DEVICE_MISMATCH");require(row.leaseHash!=null&&row.leaseHash.equals(hash(token)),409,"INPUT_JOB_LEASE_INVALID");return row;
  }
  record WebActionContext(long owner,String state,String targetHash,String origin,String observation,
      String approval,String anchorHash,String anchorRevision) {}
  /** 추론 전후 읽기 검증. 임대 연장·상태 변경·입력/저장 승인 발급은 하지 않는다. */
  WebActionContext webActionContext(String device,String credential,String id,WebActionInput.Request input) {
    work.enabled();long owner=deviceOwner(device,credential);owner(owner,input.expectedOwnerId());
    var pending=row(owner,id);require(pending.device.equals(device),403,"INPUT_DEVICE_MISMATCH");
    // 공고 원문 변경 확인은 DB 잠금 밖에서 한다.
    var target=work.gateway.materialTarget(pending.posting,pending.position);
    return work.tx.execute(tx->{
      lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");
      var row=row(owner,id);require(row.device.equals(device),403,"INPUT_DEVICE_MISMATCH");
      require(row.leaseHash!=null&&row.leaseHash.equals(hash(input.leaseToken())),409,"INPUT_JOB_LEASE_INVALID");
      require(row.leaseUntil!=null&&now().isBefore(row.leaseUntil)&&now().isBefore(row.expires),409,"INPUT_JOB_LEASE_EXPIRED");
      require(Set.of("observing","awaiting_approval","input_queued","applying").contains(row.state),409,"INPUT_JOB_STATE_CHANGED");
      actionResumeSequence(id,input.sequence(),input.siteSessionId());
      require(row.targetHash.equals(FormWorkspaceService.hash(target)),409,"INPUT_TARGET_CHANGED");
      String origin=WebActionInput.origin((String)row.target.get("applicationUrl"),false);
      require(origin.equals(WebActionInput.origin(input.pageOrigin(),true)),422,"WEB_ACTION_ORIGIN_MISMATCH");
      String anchorHash=null,anchorRevision=null;
      if(row.observation==null) {
        require(input.anchorObservationId()==null&&input.anchorObservationHash()==null&&input.anchorPageRevision()==null,
            409,"WEB_ACTION_OBSERVATION_CHANGED");
      } else {
        require(input.anchorObservationId()!=null&&row.observation.equals(input.anchorObservationId().toString()),409,"WEB_ACTION_OBSERVATION_CHANGED");
        var view=approvals.getObservation(owner,row.observation);var observation=(InputApprovalInput.Observation)view.get("observation");
        anchorHash=(String)view.get("observationHash");anchorRevision=observation.pageRevision();
        require(device.equals(view.get("deviceId"))&&input.siteSessionId().equals(observation.siteSessionId())
            &&anchorHash.equals(input.anchorObservationHash())&&anchorRevision.equals(input.anchorPageRevision())
            &&row.targetHash.equals(FormWorkspaceService.hash(view.get("target")))
            &&now().isBefore(Instant.parse((String)view.get("expiresAt"))),409,"WEB_ACTION_OBSERVATION_CHANGED");
      }
      return new WebActionContext(owner,row.state,row.targetHash,origin,row.observation,row.approval,anchorHash,anchorRevision);
    });
  }
  record ActionProgramContext(String id,long owner,String device,String posting,String position,
      Map<String,Object> target,String targetHash,String origin,String state,Instant expires) {}
  /** 이미 기록한 응답 확인 전용. 만료된 실행 임대를 연장하거나 새 쓰기를 승인하지 않는다. */
  long actionProgramAcknowledgementOwner(String device,String credential,String id,String leaseToken,String expectedOwner) {
    work.enabled();require(webActionProgramEnabled,503,"WEB_ACTION_PROGRAM_NOT_CONFIGURED");
    long owner=deviceOwner(device,credential);owner(owner,expectedOwner);
    return work.tx.execute(tx->{lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");
      var row=row(owner,id);require(row.device.equals(device),403,"INPUT_DEVICE_MISMATCH");
      require(row.leaseHash!=null&&row.leaseHash.equals(hash(leaseToken)),409,"INPUT_JOB_LEASE_INVALID");return owner;});
  }
  /** 단발 실행권 발급부터 부분 입력 가능성을 기록해 취소·만료를 단순 취소로 오인하지 않는다. */
  void actionProgramStarted(long owner,String id) {
    var row=row(owner,id);require(ACTIVE.contains(row.state),409,"INPUT_JOB_STATE_CHANGED");
    state(row,"applying",null);
  }
  boolean actionProgramSupported(long owner,String device) {return devices.supportsGeneric(owner,device);}
  /** 서버가 재시작되어 제안 캐시가 없어져도 이전 준비 행동은 재발급하지 않는다. */
  void actionResumeSequence(String id,long sequence,UUID session) {
    if(!webActionProgramEnabled)return;
    var resumed=work.jdbc.queryForList("SELECT next_sequence,proof_json FROM automation_action_resume WHERE job_id=? ORDER BY next_sequence DESC,created_at DESC LIMIT 1",id);
    if(resumed.isEmpty())return;
    var latest=resumed.getFirst();
    require(sequence>=((Number)latest.get("next_sequence")).longValue(),409,"WEB_ACTION_RESUME_SEQUENCE_CHANGED");
    require(session.toString().equals(FormObservationValidator.read((String)latest.get("proof_json")).get("siteSessionId")),409,"WEB_ACTION_RESUME_SESSION_CHANGED");
  }
  /** 재개는 원래 기기/회원만 요청한다. 만료된 이전 임대 토큰은 새 실행권으로 쓰지 않는다. */
  long actionResumeOwner(String device,String credential,String id,String expectedOwner) {
    work.enabled();require(webActionProgramEnabled,503,"WEB_ACTION_PROGRAM_NOT_CONFIGURED");
    long owner=deviceOwner(device,credential);owner(owner,expectedOwner);
    return work.tx.execute(tx->{lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");
      require(row(owner,id).device.equals(device),403,"INPUT_DEVICE_MISMATCH");return owner;});
  }
  Map<String,Object> actionResumeTarget(long owner,String id) {
    var row=row(owner,id);return work.gateway.materialTarget(row.posting,row.position);
  }
  Instant renewActionApproval(long owner,String id,String deviceId,Map<String,Object> target) {
    work.enabled();require(webActionProgramEnabled,503,"WEB_ACTION_PROGRAM_NOT_CONFIGURED");
    lock(owner);device(owner,deviceId);var row=row(owner,id);
    require(row.device.equals(deviceId)&&"needs_review".equals(row.state),409,"WEB_ACTION_RENEW_UNAVAILABLE");
    require(row.targetHash.equals(FormWorkspaceService.hash(target)),409,"INPUT_TARGET_CHANGED");
    require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job WHERE device_id=? AND id<>? AND state IN ('queued','observing','waiting_auth','awaiting_approval','input_queued','applying')",Integer.class,deviceId,id)==0,409,"INPUT_DEVICE_BUSY");
    Instant expires=now().plusSeconds(APPROVAL_SECONDS),deviceExpires=work.jdbc.queryForObject("SELECT expires_at FROM pc_question_device WHERE device_id=?",Timestamp.class,deviceId).toInstant();
    if(expires.isAfter(deviceExpires))expires=deviceExpires;
    work.jdbc.update("UPDATE automation_input_job SET expires_at=?,updated_at=? WHERE id=? AND member_id=?",Timestamp.from(expires),Timestamp.from(now()),id,owner);
    return expires;
  }
  void actionResumeValidate(long owner,String device,String id,String oldToken,Map<String,Object> target) {
    lock(owner);device(owner,device);var row=row(owner,id);
    require(row.device.equals(device),403,"INPUT_DEVICE_MISMATCH");
    require("needs_review".equals(row.state)&&now().isBefore(row.expires),409,"WEB_ACTION_RESUME_UNAVAILABLE");
    require(Objects.equals(row.leaseHash,hash(oldToken)),409,"INPUT_JOB_LEASE_INVALID");
    require(row.targetHash.equals(FormWorkspaceService.hash(target)),409,"INPUT_TARGET_CHANGED");
    require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job WHERE device_id=? AND id<>? AND state IN ('queued','observing','waiting_auth','awaiting_approval','input_queued','applying')",Integer.class,device,id)==0,409,"INPUT_DEVICE_BUSY");
    require(work.jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_job WHERE device_id=? AND expires_at>? AND state IN ('running','waiting_auth')",Integer.class,device,Timestamp.from(now()))==0,409,"INPUT_DEVICE_BUSY");
    require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_recheck WHERE device_id=? AND state IN ('queued','running')",Integer.class,device)==0,409,"WEB_ACTION_RECHECK_BUSY");
  }
  void actionResumeIssue(long owner,String id,String token,Instant until) {
    var row=row(owner,id);require("needs_review".equals(row.state)&&now().isBefore(row.expires),409,"WEB_ACTION_RESUME_UNAVAILABLE");
    require(work.jdbc.update("UPDATE automation_input_job SET state='observing',lease_hash=?,lease_until=?,error_code=NULL,updated_at=? WHERE id=? AND state='needs_review'",hash(token),Timestamp.from(until),Timestamp.from(now()),id)==1,409,"INPUT_JOB_STATE_CHANGED");
  }
  Map<String,Object> actionResumeView(long owner,String id,String token) {
    var row=row(owner,id);require(ACTIVE.contains(row.state)&&Objects.equals(row.leaseHash,hash(token))
        &&row.leaseUntil!=null&&now().isBefore(row.leaseUntil)&&now().isBefore(row.expires),409,"WEB_ACTION_RESUME_SUPERSEDED");
    var result=new LinkedHashMap<>(view(row));result.put("leaseToken",token);return result;
  }
  /** 서버 제공자 메타데이터만 보존한다. 원문·실행권·영수증과 분리한다. */
  @SuppressWarnings("unchecked")
  void actionModelTrace(long owner,String device,String id,long sequence,String role,String modelRef,String errorCode) {
    if(!webActionProgramEnabled)return;
    work.tx.executeWithoutResult(tx->{lock(owner);var row=row(owner,id);
      if(!ACTIVE.contains(row.state)||!row.device.equals(device))return;
      if(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_program WHERE job_id=? AND member_id=?",Integer.class,id,owner)==0)return;
      require(Set.of("action","text_material","file_material","source_record").contains(role),422,"WEB_ACTION_MODEL_ROLE_INVALID");
      var result=row.result==null?new LinkedHashMap<String,Object>():new LinkedHashMap<>(FormObservationValidator.read(row.result));
      var traces=new ArrayList<Map<String,Object>>();if(result.get("modelTrace") instanceof List<?> existing)traces.addAll((List<Map<String,Object>>)existing);
      var trace=new LinkedHashMap<String,Object>();trace.put("sequence",sequence);trace.put("role",role);
      trace.put("modelRef",FormWorkspaceGateway.safeModelRef(modelRef));trace.put("outcome",errorCode==null?"provider_response":"provider_error");
      trace.put("errorCode",errorCode!=null&&errorCode.matches("[A-Z0-9_]{1,100}")?errorCode:null);
      if(traces.size()<512)traces.add(trace);else result.put("modelTraceTruncated",true);
      result.put("modelTrace",traces);
      work.jdbc.update("UPDATE automation_input_job SET result_json=? WHERE id=?",FormObservationValidator.canonical(result),id);
    });
  }
  Map<String,Object> actionProgramStopped(long owner,String id,Map<String,Object> result) {
    var row=row(owner,id);var recorded=new LinkedHashMap<>(result);
    recorded.remove("modelTrace");recorded.remove("modelTraceTruncated");
    if(row.result!=null){var prior=FormObservationValidator.read(row.result);
      for(String key:List.of("modelTrace","modelTraceTruncated"))if(prior.containsKey(key))recorded.put(key,prior.get(key));}
    if(ACTIVE.contains(row.state)) {
      state(row,"needs_review",result.get("errorCode") instanceof String code&&code.matches("PC_[A-Z0-9_]{1,97}")?code:"WEB_ACTION_READBACK_REQUIRED");
      work.jdbc.update("UPDATE automation_input_job SET result_json=? WHERE id=?",FormObservationValidator.canonical(recorded),id);
    }
    return recorded;
  }
  ActionProgramContext actionProgramContext(long owner,String id) {
    work.enabled();require(webActionProgramEnabled,503,"WEB_ACTION_PROGRAM_NOT_CONFIGURED");
    var pending=row(owner,id);var target=work.gateway.materialTarget(pending.posting,pending.position);
    return actionProgramContext(owner,id,target);
  }
  ActionProgramContext actionProgramContext(long owner,String id,Map<String,Object> target) {
    work.enabled();require(webActionProgramEnabled,503,"WEB_ACTION_PROGRAM_NOT_CONFIGURED");
    return work.tx.execute(tx->{lock(owner);var row=row(owner,id);device(owner,row.device);
      require(now().isBefore(row.expires)&&Set.of("queued","observing","awaiting_approval","input_queued","applying").contains(row.state),409,"INPUT_JOB_STATE_CHANGED");
      require(row.targetHash.equals(FormWorkspaceService.hash(target)),409,"INPUT_TARGET_CHANGED");
      return new ActionProgramContext(row.id,owner,row.device,row.posting,row.position,target,row.targetHash,
          WebActionInput.origin((String)target.get("applicationUrl"),false),row.state,row.expires);
    });
  }
  Map<String,Object> actionProgramAnchor(long owner,String id) {
    var row=row(owner,id);var result=new LinkedHashMap<String,Object>();
    result.put("siteSessionId",null);result.put("anchorObservationId",null);result.put("anchorObservationHash",null);result.put("anchorPageRevision",null);
    if(row.observation!=null) {
      var view=approvals.getObservation(owner,row.observation);var observation=(InputApprovalInput.Observation)view.get("observation");
      result.put("siteSessionId",observation.siteSessionId().toString());result.put("anchorObservationId",row.observation);
      result.put("anchorObservationHash",view.get("observationHash"));result.put("anchorPageRevision",observation.pageRevision());
    }
    return result;
  }
  ActionProgramContext actionProgramContext(String device,String credential,String id,String leaseToken,String expectedOwner) {
    long owner=deviceOwner(device,credential);owner(owner,expectedOwner);var context=actionProgramContext(owner,id);
    return work.tx.execute(tx->{lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");
      var row=row(owner,id);require(row.device.equals(device),403,"INPUT_DEVICE_MISMATCH");
      require(row.leaseHash!=null&&row.leaseHash.equals(hash(leaseToken)),409,"INPUT_JOB_LEASE_INVALID");
      require(row.leaseUntil!=null&&now().isBefore(row.leaseUntil)&&now().isBefore(row.expires),409,"INPUT_JOB_LEASE_EXPIRED");
      require(row.state.equals(context.state)&&row.targetHash.equals(context.targetHash),409,"INPUT_JOB_STATE_CHANGED");return context;
    });
  }
  public Map<String,Object> heartbeat(String device,String credential,String id,Lease input) {
    long owner=deviceOwner(device,credential);return work.tx.execute(tx->{var row=leased(owner,device,credential,id,input.leaseToken());
      if(ACTIVE.contains(row.state))steps.check(id,owner);
      if(ACTIVE.contains(row.state))work.jdbc.update("UPDATE automation_input_job SET lease_until=?,updated_at=? WHERE id=?",Timestamp.from(now().plusSeconds(60)),Timestamp.from(now()),id);
      return view(row);});
  }
  public Map<String,Object> authentication(String device,String credential,String id,Lease input,boolean waiting) {
    long owner=deviceOwner(device,credential);
    return work.tx.execute(tx->{
      var row=leased(owner,device,credential,id,input.leaseToken());
      require(row.observation==null && (Set.of("observing","waiting_auth").contains(row.state)
          ||waiting&&"applying".equals(row.state)&&entryOnlyActions(row)),409,"INPUT_JOB_STATE_CHANGED");
      // 같은 이벤트의 응답 재전송만 허용하며 기존 관찰/입력 회차로 되감지 않는다.
      state(row,waiting?"waiting_auth":"observing",null);
      return view(row(owner,id));
    });
  }
  /** 양식 진입 클릭의 확인만 끝난 경우에 한해 로그인 대기로 옮긴다. 입력·첨부·저장 후에는 닫고 재개하지 않는다. */
  private boolean entryOnlyActions(Row row) {
    if(!webActionProgramEnabled)return false;
    var programs=work.jdbc.queryForList("SELECT id FROM automation_action_program WHERE job_id=? AND member_id=? AND device_id=? AND state='active' AND expires_at>?",
        row.id,row.owner,row.device,Timestamp.from(now()));
    if(programs.size()!=1)return false;
    var actions=work.jdbc.queryForList("SELECT action_name,material_ref,state,result_hash,request_grants_json FROM automation_action_lease WHERE program_id=?",programs.getFirst().get("id"));
    if(actions.isEmpty())return false;
    return actions.stream().allMatch(action->{
      if(!"click".equals(action.get("action_name"))||action.get("material_ref")!=null||!"verified".equals(action.get("state"))||action.get("result_hash")==null)return false;
      if(!(action.get("request_grants_json") instanceof String encoded))return false;
      var metadata=FormObservationValidator.read(encoded);
      return Boolean.TRUE.equals(metadata.get("entryNavigationEligible"))
          &&metadata.get("requests") instanceof List<?> requests&&requests.isEmpty();
    });
  }
  public Map<String,Object> observed(String device,String credential,String id,Observed input) {
    long owner=deviceOwner(device,credential);return work.tx.execute(tx->{var row=leased(owner,device,credential,id,input.leaseToken());
      if(row.observation!=null) { require(row.observation.equals(input.observationId().toString())&&row.state.equals("awaiting_approval"),409,"INPUT_JOB_STATE_CHANGED");return view(row); }
      require(row.state.equals("observing"),409,"INPUT_JOB_STATE_CHANGED");var observation=approvals.getObservation(owner,input.observationId().toString());
      var payload=(InputApprovalInput.Observation)observation.get("observation");
      steps.page(row.id,owner,payload.pageUrl());
      require(device.equals(observation.get("deviceId"))&&row.posting.equals(payload.postingId())&&row.position.equals(payload.positionId())&&row.targetHash.equals(FormWorkspaceService.hash(observation.get("target"))),422,"INPUT_JOB_OBSERVATION_MISMATCH");
      require(now().isBefore(Instant.parse((String)observation.get("expiresAt"))),409,"INPUT_OBSERVATION_EXPIRED");
      work.jdbc.update("UPDATE automation_input_job SET observation_id=?,state='awaiting_approval',updated_at=? WHERE id=?",input.observationId().toString(),Timestamp.from(now()),id);
      return view(row(owner,id));});
  }
  private Map<String,Object> grant(Row row,String approvalId) {
    var grant=approvals.getApproval(row.owner,approvalId);var input=(InputApprovalInput.Approval)grant.get("approval");
    require(row.device.equals(grant.get("deviceId"))&&input.observationId().toString().equals(row.observation),422,"INPUT_JOB_APPROVAL_MISMATCH");
    require("active".equals(grant.get("state")),409,"INPUT_APPROVAL_INACTIVE");return grant;
  }
  public Map<String,Object> start(long owner,String id,Start input) {
    owner(owner,input.expectedOwnerId());return work.tx.execute(tx->{lock(owner);var row=expire(row(owner,id));device(owner,row.device);
      steps.check(id,owner);
      if(row.approval!=null) { require(row.approval.equals(input.approvalId().toString()),409,"INPUT_JOB_APPROVAL_CHANGED");return view(row); }
      require(row.state.equals("awaiting_approval"),409,"INPUT_JOB_STATE_CHANGED");grant(row,input.approvalId().toString());
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job WHERE approval_id=?",Integer.class,input.approvalId().toString())==0,409,"INPUT_APPROVAL_ALREADY_USED");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_round WHERE approval_id=?",Integer.class,input.approvalId().toString())==0,409,"INPUT_APPROVAL_ALREADY_USED");
      work.jdbc.update("UPDATE automation_input_job SET approval_id=?,state='input_queued',updated_at=? WHERE id=?",input.approvalId().toString(),Timestamp.from(now()),id);return view(row(owner,id));});
  }
  public Map<String,Object> begin(String device,String credential,String id,Begin input) {
    long owner=deviceOwner(device,credential);return work.tx.execute(tx->{var row=leased(owner,device,credential,id,input.leaseToken());
      steps.check(id,owner);
      // 응답을 잃어도 두 번째 begin에는 작업을 주지 않는다. 그대로 입력했는지 알 수 없기 때문이다.
      require(row.state.equals("input_queued"),409,"INPUT_JOB_ALREADY_STARTED_OR_STOPPED");var grant=grant(row,row.approval);
      require(input.observationId().toString().equals(row.observation)&&input.approvalId().toString().equals(row.approval),409,"INPUT_JOB_APPROVAL_CHANGED");
      int sequence=work.jdbc.queryForObject("SELECT COALESCE(MAX(sequence_no),0)+1 FROM automation_input_round WHERE job_id=?",Integer.class,id);
      require(sequence<=10,409,"INPUT_JOB_ROUND_LIMIT");
      work.jdbc.update("INSERT INTO automation_input_round(job_id,sequence_no,observation_id,approval_id,state,created_at,updated_at) VALUES(?,?,?,?,'applying',?,?)",id,sequence,row.observation,row.approval,Timestamp.from(now()),Timestamp.from(now()));
      state(row,"applying",null);return Map.of("job",view(row(owner,id)),"approval",grant,"observation",approvals.getObservation(owner,row.observation));});
  }
  private void validateReceipts(long owner,Row row,List<Receipt> receipts,boolean complete,Map<String,Object> target) {
    var input=(InputApprovalInput.Approval)grant(row,row.approval).get("approval");var bindings=input.bindings();
    require((!complete||receipts.size()==bindings.size()) && receipts.stream().map(Receipt::fieldRef).distinct().count()==receipts.size()
        &&receipts.stream().allMatch(r->bindings.stream().anyMatch(b->b.fieldRef().equals(r.fieldRef())&&b.materialRef().equals(r.materialRef()))),422,"INPUT_JOB_RECEIPTS_MISMATCH");
    var hashes=approvals.receiptHashes(owner,row.approval,target);
    require(receipts.stream().allMatch(r->r.sha256().equals(hashes.get(r.fieldRef()))),422,"INPUT_JOB_RECEIPT_HASH_MISMATCH");
  }
  public Map<String,Object> reobserve(String device,String credential,String id,Reobserve input) {
    long owner=deviceOwner(device,credential);var pending=row(owner,id);require(pending.device.equals(device),403,"INPUT_DEVICE_MISMATCH");
    var target=work.gateway.materialTarget(pending.posting,pending.position);
    String transition=hash(canonical(Map.of("approvalId",input.approvalId(),"observationId",input.observationId(),"receipts",input.receipts(),
        "transitionKind",input.transitionKind(),"navigationRef",Objects.toString(input.navigationRef(),""))));
    return work.tx.execute(tx->{var row=leased(owner,device,credential,id,input.leaseToken());
      var prior=work.jdbc.queryForList("SELECT transition_hash FROM automation_input_round WHERE job_id=? AND approval_id=? AND transition_hash IS NOT NULL",String.class,id,input.approvalId().toString());
      if(!prior.isEmpty()) {require(prior.getFirst().equals(transition),409,"INPUT_JOB_REOBSERVATION_CONFLICT");return view(row);}
      require(row.state.equals("applying")&&input.approvalId().toString().equals(row.approval),409,"INPUT_JOB_STATE_CHANGED");
      require(rounds(id).size()<10,409,"INPUT_JOB_ROUND_LIMIT");
      var previous=(InputApprovalInput.Observation)approvals.getObservation(owner,row.observation).get("observation");
      boolean advancing="NEXT".equals(input.transitionKind());
      boolean adding="ADD_ROW".equals(input.transitionKind());
      var approval=(InputApprovalInput.Approval)grant(row,row.approval).get("approval");
      var control=previous.controls().stream().filter(c->c.ref().equals(input.navigationRef())).findFirst().orElse(null);
      require(advancing||adding ? input.navigationRef()!=null && input.navigationRef().equals(approval.navigationRef())
          && control!=null && control.action().name().equals(input.transitionKind())
          : input.navigationRef()==null,422,"INPUT_JOB_NAVIGATION_NOT_APPROVED");
      var observed=approvals.getObservation(owner,input.observationId().toString());var next=(InputApprovalInput.Observation)observed.get("observation");
      steps.page(row.id,owner,next.pageUrl());
      require(device.equals(observed.get("deviceId"))&&row.posting.equals(next.postingId())&&row.position.equals(next.positionId())
          &&row.targetHash.equals(FormWorkspaceService.hash(observed.get("target")))
          &&(advancing || previous.pageUrl().equals(next.pageUrl()))&&previous.siteSessionId().equals(next.siteSessionId())
          &&(!previous.pageRevision().equals(next.pageRevision()) || advancing && !previous.pageUrl().equals(next.pageUrl())),422,"INPUT_JOB_REOBSERVATION_MISMATCH");
      require(now().isBefore(Instant.parse((String)observed.get("expiresAt"))),409,"INPUT_OBSERVATION_EXPIRED");
      if(adding) {
        String scope=control.label().substring(0,control.label().length()-3);
        require(next.fields().stream().allMatch(f->f.label().equals(scope)||f.label().startsWith(scope+" ")||f.label().startsWith(scope+"\n")),422,"INPUT_JOB_ROW_SCOPE_MISMATCH");
      }
      validateReceipts(owner,row,input.receipts(),advancing||adding,target);
      int changed=work.jdbc.update("UPDATE automation_input_round SET state='reobserved',next_observation_id=?,receipts_json=?,transition_hash=?,updated_at=? WHERE job_id=? AND approval_id=? AND state='applying'",
          input.observationId().toString(),canonical(Map.of("receipts",input.receipts(),"transitionKind",input.transitionKind())),transition,Timestamp.from(now()),id,row.approval);
      require(changed==1,409,"INPUT_JOB_ROUND_CHANGED");revoke(row);
      work.jdbc.update("UPDATE automation_input_job SET observation_id=?,approval_id=NULL,state='awaiting_approval',updated_at=? WHERE id=?",input.observationId().toString(),Timestamp.from(now()),id);
      return view(row(owner,id));});
  }
  public Map<String,Object> result(String device,String credential,String id,Result input) {
    long owner=deviceOwner(device,credential);String body=canonical(Map.of("receipts",input.receipts(),"observationId",input.observationId(),"approvalId",input.approvalId())),digest=hash(body);
    var pending=row(owner,id);require(pending.device.equals(device),403,"INPUT_DEVICE_MISMATCH");
    // 외부 공고 조회는 DB 잠금 전. 이미 수락한 동일 영수증 재전송은 당시 결과만 돌려준다.
    var target=pending.resultHash==null?work.gateway.materialTarget(pending.posting,pending.position):pending.target;
    return work.tx.execute(tx->{var row=leased(owner,device,credential,id,input.leaseToken());
      require(input.observationId().toString().equals(row.observation)&&input.approvalId().toString().equals(row.approval),409,"INPUT_JOB_APPROVAL_CHANGED");
      if(row.resultHash!=null) { require(row.resultHash.equals(digest),409,"INPUT_JOB_RESULT_CONFLICT");return view(row); }
      require(row.state.equals("applying"),409,"INPUT_JOB_STATE_CHANGED");validateReceipts(owner,row,input.receipts(),true,target);
      require(work.jdbc.update("UPDATE automation_input_round SET state='verified',receipts_json=?,updated_at=? WHERE job_id=? AND approval_id=? AND state='applying'",body,Timestamp.from(now()),id,row.approval)==1,409,"INPUT_JOB_ROUND_CHANGED");
      work.jdbc.update("UPDATE automation_input_job SET state='input_verified',result_json=?,result_hash=?,updated_at=? WHERE id=?",body,digest,Timestamp.from(now()),id);
      return view(row(owner,id));});
  }
  public Map<String,Object> fail(String device,String credential,String id,Failed input) {
    long owner=deviceOwner(device,credential);return work.tx.execute(tx->{var row=leased(owner,device,credential,id,input.leaseToken());
      if(ACTIVE.contains(row.state)) { revoke(row);state(row,"needs_review",input.errorCode()); }return view(row(owner,id));});
  }
}
