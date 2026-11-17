package com.jobis.api.formobservation;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;

/** 사이트 쿠키 없이 기기 실행권만 보관한다. 읽기 작업만 재임대할 수 있다. */
@Service
public class PcQuestionService {
  private final FormWorkspaceService work;
  private final LocalQuestionService questions;
  @org.springframework.beans.factory.annotation.Value("${WEB_ACTION_PROGRAM_ENABLED:false}")
  private boolean webActionProgramEnabled;
  private static final SecureRandom RANDOM=new SecureRandom();
  private static final Set<String> TERMINAL=Set.of("succeeded","failed","cancelled","expired");
  public PcQuestionService(FormWorkspaceService work,LocalQuestionService questions){this.work=work;this.questions=questions;}
  private static String secret(){byte[] b=new byte[32];RANDOM.nextBytes(b);return Base64.getUrlEncoder().withoutPadding().encodeToString(b);}
  private static String hash(String s){return FormObservationValidator.hash(s);}
  private static FormWorkspaceService.Failure fail(int status,String code){return new FormWorkspaceService.Failure(status,code);}
  private Instant now(){return work.clock.instant();}
  private Timestamp stamp(Instant t){return Timestamp.from(t);}
  private void ownerLock(long owner){
    if(work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty())throw fail(401,"AUTHENTICATION_REQUIRED");
  }
  record Device(String id,Long owner,String label,String state,Instant expires,Instant pairingExpires,Instant seen){}
  /** 호출자가 연 트랜잭션에서 회원→기기 순서로 잠근다. 연결된 기기의 소유자만 반환한다. */
  long activeOwner(String id,String credential) { return device(id,credential,false,true).owner; }
  private Device device(String id,String credential,boolean pending,boolean lock){
    if(id==null||credential==null||!credential.matches("[A-Za-z0-9_-]{43}"))throw fail(401,"PC_DEVICE_AUTH_REQUIRED");
    // 같은 회원의 여러 PC에서 요청 교체/완료가 교차해도 회원→기기→작업 순서로 잠근다.
    if(lock){var prior=device(id,credential,pending,false);if(prior.owner!=null)ownerLock(prior.owner);}
    var rows=work.jdbc.query("SELECT * FROM pc_question_device WHERE device_id=? AND secret_hash=?"+(lock?" FOR UPDATE":""),
      (r,n)->new Device(r.getString("device_id"),(Long)r.getObject("member_id"),r.getString("label"),r.getString("state"),r.getTimestamp("expires_at").toInstant(),r.getTimestamp("pairing_expires_at").toInstant(),r.getTimestamp("last_seen_at")==null?null:r.getTimestamp("last_seen_at").toInstant()),id,hash(credential));
    if(rows.isEmpty())throw fail(401,"PC_DEVICE_AUTH_REQUIRED");var d=rows.getFirst();
    if(!now().isBefore(d.expires)||(!d.state.equals("active")&&!(pending&&d.state.equals("pending")&&now().isBefore(d.pairingExpires))))throw fail(401,"PC_DEVICE_REVOKED_OR_EXPIRED");
    if(d.owner!=null&&work.jdbc.queryForObject("SELECT COUNT(*) FROM app_member WHERE id=? AND status='ACTIVE'",Integer.class,d.owner)!=1)throw fail(401,"PC_DEVICE_REVOKED_OR_EXPIRED");
    return d;
  }
  public Map<String,Object> begin(String label,String source){
    work.enabled();if(label==null||label.isBlank()||label.length()>64||label.chars().anyMatch(Character::isISOControl))throw fail(400,"PC_DEVICE_LABEL_INVALID");
    Instant t=now();String sourceHash=hash(source==null?"unknown":source);
    if(work.jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_device WHERE source_hash=? AND created_at>?",Integer.class,sourceHash,stamp(t.minusSeconds(600)))>=5
      ||work.jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_device WHERE created_at>?",Integer.class,stamp(t.minusSeconds(600)))>=1000)throw fail(429,"PC_PAIRING_RATE_LIMITED");
    String id=UUID.randomUUID().toString(),token=secret(),code=secret().replaceAll("[^A-Za-z0-9]","").substring(0,10).toUpperCase(Locale.ROOT);
    work.jdbc.update("INSERT INTO pc_question_device(device_id,label,secret_hash,code_hash,source_hash,state,pairing_expires_at,expires_at,created_at) VALUES(?,?,?,?,?,'pending',?,?,?)",
      id,label,hash(token),hash(code),sourceHash,stamp(t.plusSeconds(600)),stamp(t.plusSeconds(600)),stamp(t));
    return Map.of("deviceId",id,"credential",token,"connectionCode",code,"expiresAt",t.plusSeconds(600).toString());
  }
  public Map<String,Object> approve(long owner,String code){
    work.enabled();if(code==null||!code.matches("[A-Z0-9]{10}"))throw fail(400,"PC_CONNECTION_CODE_INVALID");
    return work.tx.execute(tx->{
      if(work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty())throw fail(401,"AUTHENTICATION_REQUIRED");
      var rows=work.jdbc.queryForList("SELECT device_id FROM pc_question_device WHERE code_hash=? AND state='pending' AND pairing_expires_at>? FOR UPDATE",String.class,hash(code),stamp(now()));
      if(rows.isEmpty())throw fail(404,"PC_CONNECTION_CODE_INVALID");
      if(work.jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_device WHERE member_id=? AND state='active' AND expires_at>?",Integer.class,owner,stamp(now()))>=5)throw fail(409,"PC_DEVICE_LIMIT");
      String id=rows.getFirst();work.jdbc.update("UPDATE pc_question_device SET member_id=?,state='active',expires_at=? WHERE device_id=?",owner,stamp(now().plusSeconds(30L*86400)),id);
      return Map.<String,Object>of("deviceId",id,"connected",true);
    });
  }
  public Map<String,Object> status(String id,String token){
    return status(id,token,false);
  }
  void advertiseGeneric(String id,boolean supported) {
    if(webActionProgramEnabled)work.jdbc.update("UPDATE pc_question_device SET generic_action_seen_at=? WHERE device_id=? AND state='active'",supported?stamp(now()):null,id);
  }
  boolean supportsGeneric(long owner,String id) {
    return webActionProgramEnabled&&work.jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_device WHERE device_id=? AND member_id=? AND state='active' AND expires_at>? AND generic_action_seen_at>?",Integer.class,id,owner,stamp(now()),stamp(now().minusSeconds(120)))==1;
  }
  public Map<String,Object> status(String id,String token,boolean supportsGeneric){
    var d=device(id,token,true,false);if(d.state.equals("active"))work.jdbc.update("UPDATE pc_question_device SET last_seen_at=? WHERE device_id=?",stamp(now()),id);
    if(d.state.equals("active"))advertiseGeneric(id,supportsGeneric);
    var out=new LinkedHashMap<String,Object>();out.put("deviceId",id);out.put("state",d.state);out.put("ownerId",d.owner==null?null:String.valueOf(d.owner));out.put("expiresAt",d.expires.toString());return out;
  }
  public List<Map<String,Object>> list(long owner){
    return work.jdbc.query("SELECT device_id,label,last_seen_at,expires_at FROM pc_question_device WHERE member_id=? AND state='active' AND expires_at>? ORDER BY created_at",(r,n)->{
      var out=new LinkedHashMap<String,Object>();out.put("deviceId",r.getString("device_id"));out.put("label",r.getString("label"));
      out.put("capabilities",supportsGeneric(owner,r.getString("device_id"))?List.of("generic-action.v1"):List.of());
      var seen=r.getTimestamp("last_seen_at");out.put("online",seen!=null&&seen.toInstant().isAfter(now().minusSeconds(45)));out.put("lastSeenAt",seen==null?null:seen.toInstant().toString());out.put("expiresAt",r.getTimestamp("expires_at").toInstant().toString());return out;
    },owner,stamp(now()));
  }
  /** 연결된 PC가 모두 같은 이름이라 어느 PC인지 가릴 수 없었다(2026-11-17). 본인 계정에 연결된 PC의 이름만 바꾼다. */
  public Map<String,Object> rename(long owner,String id,String label){
    String value=label==null?"":label.strip();
    if(value.isEmpty()||value.length()>64||value.chars().anyMatch(Character::isISOControl))throw fail(400,"PC_DEVICE_LABEL_INVALID");
    int changed=work.jdbc.update("UPDATE pc_question_device SET label=? WHERE device_id=? AND member_id=? AND state='active'",value,id,owner);
    if(changed!=1)throw fail(404,"PC_DEVICE_NOT_FOUND");
    return Map.of("deviceId",id,"label",value);
  }
  public void revoke(long owner,String id){work.tx.executeWithoutResult(tx->{
    ownerLock(owner);
    if(work.jdbc.queryForList("SELECT device_id FROM pc_question_device WHERE device_id=? AND member_id=? FOR UPDATE",id,owner).isEmpty())throw fail(404,"PC_DEVICE_NOT_FOUND");
    work.jdbc.update("UPDATE pc_question_device SET state='revoked' WHERE device_id=?",id);
    work.jdbc.update("UPDATE pc_question_job SET state='cancelled',error_code='PC_DEVICE_REVOKED',updated_at=? WHERE device_id=? AND expires_at>? AND state IN ('queued','running','waiting_auth')",stamp(now()),id,stamp(now()));
    endDeviceWork(owner,id);
  });}
  /**
   * 해제한 PC는 다시 연결해도 새 기기가 되므로, 그 PC에 걸린 끝나지 않은 작업은 이어질 수 없다. 그대로 두면 지원 목록에 입력 작업이
   * 기한(최대 60분)까지 '대기 중'으로, 승인한 초안이 '승인됨'으로 남아 같은 트랜잭션에서 함께 끝낸다(S15P31B103-433).
   * 종료 상태는 각 서비스의 기존 종료 경로를 따른다. 이미 끝난 작업(입력 확인·저장 확인·사용자가 닫은 지원 등)은 바꾸지 않는다.
   * 회원→기기 잠금을 잡은 뒤에만 호출한다. 다른 경로도 회원 행을 먼저 잠그므로 잠금 순서가 같다.
   */
  private void endDeviceWork(long owner,String id){
    Timestamp t=stamp(now());
    // InputJobService.expire와 같다. 입력 승인을 철회하고, 쓰는 중이던 작업은 실제로 입력됐는지 알 수 없어 확인 필요로 둔다.
    // 그 밖은 만료다. cancelled는 사용자가 지원을 닫아 목록에서 내린 상태라 쓰지 않는다.
    work.jdbc.update("UPDATE automation_input_approval SET state='revoked',revoked_at=? WHERE member_id=? AND state='active' AND observation_id IN (SELECT id FROM automation_input_observation WHERE device_id=? AND member_id=?)",t,owner,id,owner);
    work.jdbc.update("UPDATE automation_input_job SET state='needs_review',error_code='PC_DEVICE_REVOKED',updated_at=? WHERE device_id=? AND member_id=? AND state IN ('input_queued','applying')",t,id,owner);
    work.jdbc.update("UPDATE automation_input_job SET state='expired',error_code='PC_DEVICE_REVOKED',updated_at=? WHERE device_id=? AND member_id=? AND state IN ('queued','observing','waiting_auth','awaiting_approval')",t,id,owner);
    // WebActionProgramService.revoke와 같다. 결과를 이미 남긴 needs_review 프로그램은 그대로 둔다.
    work.jdbc.update("UPDATE automation_action_program SET state='revoked',revoked_at=? WHERE device_id=? AND member_id=? AND state='active'",t,id,owner);
    // DraftApprovalService.revoke와 같다. 실행권을 이미 내준 초안은 저장됐는지 알 수 없어 확인 필요로 둔다.
    work.jdbc.update("UPDATE automation_draft_preparation SET state='needs_review',updated_at=? WHERE device_id=? AND member_id=? AND state='consumed'",t,id,owner);
    work.jdbc.update("UPDATE automation_draft_preparation SET state='revoked',updated_at=? WHERE device_id=? AND member_id=? AND state IN ('awaiting_approval','approved')",t,id,owner);
    // 읽기 전용 재조회는 각 서비스의 cancel과 같다.
    work.jdbc.update("UPDATE automation_draft_recheck SET state='cancelled',completed_at=? WHERE device_id=? AND member_id=? AND state IN ('queued','running')",t,id,owner);
    work.jdbc.update("UPDATE automation_action_recheck SET state='cancelled',completed_at=? WHERE device_id=? AND member_id=? AND state IN ('queued','running')",t,id,owner);
  }
  public void disconnect(String id,String credential){var d=device(id,credential,false,false);revoke(d.owner,id);}
  public Map<String,Object> enqueue(long owner,String app,String id,boolean authenticated){
    return enqueue(owner,app,id,authenticated,false);
  }
  public Map<String,Object> enqueue(long owner,String app,String id,boolean authenticated,boolean forceRefresh){
    work.enabled();return work.tx.execute(tx->{
      ownerLock(owner);
      if(id!=null && work.jdbc.queryForList("SELECT device_id FROM pc_question_device WHERE device_id=? AND member_id=? AND state='active' AND expires_at>? FOR UPDATE",id,owner,stamp(now())).isEmpty())throw fail(404,"PC_DEVICE_NOT_FOUND");
      var application=work.own(owner,app,false);work.current(application);
      // 같은 요청의 재시도는 진행 중인 수집을 취소하거나 새 실행을 만들지 않는다.
      var active=work.jdbc.queryForList("SELECT j.job_id,j.device_id,j.include_authenticated FROM pc_question_job j JOIN local_question_request q ON q.request_id=j.request_id WHERE j.application_id=? AND j.state IN ('queued','running','waiting_auth') AND j.expires_at>? AND q.binding_revision=? ORDER BY j.created_at DESC LIMIT 1",app,stamp(now()),application.revision());
      if(!forceRefresh && !active.isEmpty()){
        var running=active.getFirst();
        Object auth=running.get("include_authenticated");
        boolean sameScope=authenticated==(Boolean.TRUE.equals(auth) || auth instanceof Number n && n.intValue()==1);
        if((id==null || id.equals(str(running,"device_id"))) && sameScope)
          return view(owner,app,str(running,"job_id"));
        throw fail(409,"PC_QUESTION_ALREADY_RUNNING");
      }
      var cache=work.questionCache(application,work.observation(application));
      if(!forceRefresh && Boolean.TRUE.equals(cache.get(authenticated?"authenticatedReusable":"previewReusable")))
        return Map.<String,Object>of("state","cached","applicationId",app,"questionCache",cache);
      if(id==null)throw fail(400,"PC_DEVICE_REQUIRED");
      // 이전 작업이 늦게 도착해 새 양식을 덮어쓰지 않도록 새 local_question_request revision을 발급한다.
      boolean generic=!lgTarget(application.url());
      if(generic&&!webActionProgramEnabled)throw fail(503,"GENERIC_QUESTION_NOT_ENABLED");
      var request=questions.request(owner,app,generic);String job=UUID.randomUUID().toString();
      work.jdbc.update("UPDATE pc_question_job SET state='cancelled',error_code='PC_JOB_REPLACED',updated_at=? WHERE application_id=? AND expires_at>? AND state IN ('queued','running','waiting_auth')",stamp(now()),app,stamp(now()));
      work.jdbc.update("INSERT INTO pc_question_job(job_id,device_id,application_id,request_id,application_url,adapter_id,include_authenticated,state,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'queued',?,?,?)",
        job,id,app,request.get("requestId"),request.get("applicationUrl"),generic?"generic-question.v1":"lg-careers.v1",authenticated,stamp(Instant.parse((String)request.get("expiresAt"))),stamp(now()),stamp(now()));
      return view(owner,app,job);
    });
  }
  private static boolean lgTarget(String url){try{LgQuestionValidator.notice(url);return true;}catch(RuntimeException ignored){return false;}}
  private Map<String,Object> row(String job,boolean lock){
    var rows=work.jdbc.queryForList("SELECT * FROM pc_question_job WHERE job_id=?"+(lock?" FOR UPDATE":""),job);if(rows.isEmpty())throw fail(404,"PC_JOB_NOT_FOUND");return rows.getFirst();
  }
  private String str(Map<String,Object> r,String key){return (String)r.get(key);}
  static Instant instant(Map<String,Object> r,String key){
    Object v=r.get(key);if(v==null)return null;
    // MySQL Connector/J의 DATETIME getObject는 LocalDateTime, H2는 Timestamp다.
    if(v instanceof java.time.LocalDateTime local)return local.toInstant(java.time.ZoneOffset.UTC);
    return ((Timestamp)v).toInstant();
  }
  private long number(Map<String,Object> r,String key){return ((Number)r.get(key)).longValue();}
  private void expire(String device){work.jdbc.update("UPDATE pc_question_job SET state='expired',error_code='PC_JOB_EXPIRED',updated_at=? WHERE device_id=? AND expires_at<=? AND state IN ('queued','running','waiting_auth')",stamp(now()),device,stamp(now()));}
  public Map<String,Object> claim(String id,String token){
    return claim(id,token,false);
  }
  public Map<String,Object> claim(String id,String token,boolean genericQuestion){
    return work.tx.execute(tx->{var d=device(id,token,false,true);expire(id);
      work.jdbc.update("UPDATE pc_question_device SET last_seen_at=? WHERE device_id=?",stamp(now()),id);
      if(work.jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_job WHERE device_id=? AND state IN ('running','waiting_auth') AND lease_expires_at>?",Integer.class,id,stamp(now()))>0)return Map.of("job",Collections.emptyMap());
      var candidates=work.jdbc.queryForList("SELECT job_id FROM pc_question_job WHERE device_id=? AND (adapter_id='lg-careers.v1' OR (? AND adapter_id='generic-question.v1')) AND (state='queued' OR (state IN ('running','waiting_auth') AND lease_expires_at<=?)) ORDER BY created_at LIMIT 1 FOR UPDATE",String.class,id,genericQuestion&&webActionProgramEnabled,stamp(now()));
      if(candidates.isEmpty())return Map.of("job",Collections.emptyMap());
      String job=candidates.getFirst();var r=row(job,false);
      if(number(r,"generation")>=3){work.jdbc.update("UPDATE pc_question_job SET state='failed',error_code='PC_RETRY_LIMIT',updated_at=? WHERE job_id=?",stamp(now()),job);return Map.of("job",Collections.emptyMap());}
      String lease=secret();long generation=number(r,"generation")+1;
      work.jdbc.update("UPDATE pc_question_job SET state='running',generation=?,lease_hash=?,lease_expires_at=?,event_seq=0,updated_at=? WHERE job_id=?",generation,hash(lease),stamp(now().plusSeconds(60)),stamp(now()),job);
      return Map.of("job",Map.of("jobId",job,"applicationId",str(r,"application_id"),"requestId",str(r,"request_id"),"applicationUrl",str(r,"application_url"),"adapterId",str(r,"adapter_id"),"includeAuthenticated",r.get("include_authenticated"),"generation",generation,"leaseToken",lease,"expiresAt",instant(r,"expires_at").toString(),"ownerId",String.valueOf(d.owner)));
    });
  }
  /** 모델 호출 전후 실행권을 확인한다. 네트워크 대기 중 DB 잠금은 잡지 않는다. */
  public Map<String,Object> suggestQuestions(String id,String token,String job,QuestionSuggestionInput.Request request){
    work.enabled();if(!webActionProgramEnabled)throw fail(503,"GENERIC_QUESTION_NOT_ENABLED");
    var observation=QuestionSuggestionInput.validate(request);
    work.tx.executeWithoutResult(tx->{device(id,token,false,true);var r=leased(id,job,request.generation(),request.leaseToken(),false);
      if(!"generic-question.v1".equals(str(r,"adapter_id")))throw fail(409,"PC_QUESTION_ADAPTER_MISMATCH");
      if(!WebActionInput.origin(str(r,"application_url"),false).equals(request.pageOrigin()))throw fail(409,"PC_QUESTION_ORIGIN_MISMATCH");
    });
    var result=work.gateway.suggestQuestions(observation,request.pageOrigin());
    QuestionSuggestionInput.validateSuggestion(result.suggestion(),observation);
    work.tx.executeWithoutResult(tx->{device(id,token,false,true);leased(id,job,request.generation(),request.leaseToken(),false);});
    var out=new LinkedHashMap<String,Object>();out.put("suggestion",result.suggestion());out.put("modelRef",result.modelRef());return out;
  }
  private Map<String,Object> leased(String id,String job,long generation,String lease,boolean completed){
    var r=row(job,true);if(!id.equals(str(r,"device_id"))||generation!=number(r,"generation")||lease==null||!hash(lease).equals(str(r,"lease_hash")))throw fail(409,"PC_LEASE_LOST");
    if(completed&&"succeeded".equals(str(r,"state")))return r;
    if(TERMINAL.contains(str(r,"state"))||!now().isBefore(instant(r,"expires_at"))||!now().isBefore(instant(r,"lease_expires_at")))throw fail(409,"PC_LEASE_LOST");return r;
  }
  public Map<String,Object> event(String id,String token,String job,long generation,String lease,long sequence,String state,String error){
    if(sequence<1||state==null||!Set.of("running","waiting_auth","failed").contains(state)||error!=null&&!Set.of("PC_COLLECTION_FAILED","PC_SITE_UNSUPPORTED","PC_LOGIN_EXPIRED","PC_SESSION_STORAGE_FAILED").contains(error))throw fail(400,"PC_EVENT_INVALID");
    return work.tx.execute(tx->{device(id,token,false,true);var r=leased(id,job,generation,lease,false);
      if(sequence<=number(r,"event_seq"))return Map.of("accepted",false,"state",str(r,"state"));
      work.jdbc.update("UPDATE pc_question_job SET state=?,event_seq=?,error_code=?,lease_expires_at=?,updated_at=? WHERE job_id=?",state,sequence,error,stamp(now().plusSeconds(60)),stamp(now()),job);
      work.jdbc.update("UPDATE pc_question_device SET last_seen_at=? WHERE device_id=?",stamp(now()),id);return Map.of("accepted",true,"state",state);
    });
  }
  public Map<String,Object> complete(String id,String token,String job,long generation,String lease,byte[] input){
    if(input.length>900000)throw fail(413,"PC_RESULT_TOO_LARGE");String inputHash=hash(new String(input,StandardCharsets.UTF_8));
    return work.tx.execute(tx->{var d=device(id,token,false,true);var r=leased(id,job,generation,lease,true);
      if("succeeded".equals(str(r,"state"))){if(!inputHash.equals(str(r,"result_hash")))throw fail(409,"PC_RESULT_CONFLICT");return Map.of("stored",true,"replayed",true);}
      boolean authenticated=Boolean.TRUE.equals(r.get("include_authenticated"))||r.get("include_authenticated") instanceof Number n&&n.intValue()==1;
      questions.result(d.owner,str(r,"application_id"),str(r,"request_id"),input,"generic-question.v1".equals(str(r,"adapter_id")),authenticated);
      work.jdbc.update("UPDATE pc_question_job SET state='succeeded',result_hash=?,updated_at=? WHERE job_id=?",inputHash,stamp(now()),job);
      return Map.of("stored",true,"replayed",false);
    });
  }
  public Map<String,Object> latest(long owner,String app){work.own(owner,app,false);var ids=work.jdbc.queryForList("SELECT job_id FROM pc_question_job WHERE application_id=? ORDER BY created_at DESC LIMIT 1",String.class,app);return ids.isEmpty()?Map.of():view(owner,app,ids.getFirst());}
  public Map<String,Object> view(long owner,String app,String job){
    work.own(owner,app,false);var r=row(job,false);if(!app.equals(str(r,"application_id")))throw fail(404,"PC_JOB_NOT_FOUND");
    // 상태 GET은 쓰기 잠금을 잡지 않는다. 만료의 DB 반영은 owner→device→job 순서의 claim에서만 한다.
    // 완료·실패·취소 결과는 기한이 지나도 그대로 보존하고, 아직 활성인 작업만 응답에서 만료로 표시한다.
    boolean expired=Set.of("queued","running","waiting_auth").contains(str(r,"state"))&&!now().isBefore(instant(r,"expires_at"));
    var out=new LinkedHashMap<String,Object>();out.put("state",expired?"expired":r.get("state"));out.put("generation",r.get("generation"));
    out.put("jobId",job);out.put("deviceId",str(r,"device_id"));out.put("adapterId",str(r,"adapter_id"));out.put("errorCode",expired?"PC_JOB_EXPIRED":str(r,"error_code"));out.put("expiresAt",instant(r,"expires_at").toString());return out;
  }
  public void cancel(long owner,String app,String job){work.own(owner,app,false);work.tx.executeWithoutResult(tx->{ownerLock(owner);var r=row(job,true);if(!app.equals(str(r,"application_id")))throw fail(404,"PC_JOB_NOT_FOUND");if(!TERMINAL.contains(str(r,"state")))work.jdbc.update("UPDATE pc_question_job SET state='cancelled',updated_at=? WHERE job_id=? AND expires_at>?",stamp(now()),job,stamp(now()));});}
}
