package com.jobis.api.formobservation;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** RPC 동안 DB 잠금을 잡지 않고, 저장 직전에 소유권·세션·revision을 다시 확인한다. */
@Service
public class FormWorkspaceService {
  final JdbcTemplate jdbc;final FormWorkspaceGateway gateway;final Clock clock;final TransactionTemplate tx;final boolean enabled;
  public FormWorkspaceService(JdbcTemplate jdbc,FormWorkspaceGateway gateway,Clock clock,PlatformTransactionManager manager,
      @Value("${FORM_WORKSPACE_ENABLED:false}") boolean enabled){this.jdbc=jdbc;this.gateway=gateway;this.clock=clock;this.tx=new TransactionTemplate(manager);this.enabled=enabled;}
  public static class Failure extends RuntimeException {
    final int status;final String code;
    Failure(int status,String code){super(code);this.status=status;this.code=code;}
  }
  static String json(Object o){return FormObservationValidator.canonical(o);}
  static String hash(Object o){return FormObservationValidator.hash(json(o));}
  Timestamp now(){return Timestamp.from(clock.instant());}
  void enabled(){if(!enabled)throw new Failure(503,"FORM_WORKSPACE_NOT_CONFIGURED");}
  record Row(String id,long owner,String target,String session,long revision,String state,String observation,
      String postingRef,String posting,String position,String url,String title,String name){}
  Row own(long owner,String id,boolean lock){
    var rows=jdbc.query("""
        SELECT w.*,t.posting_ref,t.source_posting,t.source_position,t.application_url,t.title,t.position_name
        FROM form_workspace w JOIN form_workspace_target t ON t.target_id=w.target_id
        WHERE w.application_id=? AND w.member_id=?
        """+(lock?" FOR UPDATE":""),(r,n)->new Row(r.getString("application_id"),r.getLong("member_id"),r.getString("target_id"),
        r.getString("session_id"),r.getLong("revision"),r.getString("state"),r.getString("observation_id"),r.getString("posting_ref"),
        r.getString("source_posting"),r.getString("source_position"),r.getString("application_url"),r.getString("title"),r.getString("position_name")),id,owner);
    if(rows.isEmpty())throw new Failure(404,"FORM_WORKSPACE_NOT_FOUND");return rows.getFirst();
  }
  public Map<String,Object> create(long owner,String posting,String position){
    enabled();var target=gateway.target(posting,position);String key=hash(target);
    String id=tx.execute(s->{
      if(jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty())throw new Failure(401,"AUTHENTICATION_REQUIRED");
      var prior=jdbc.queryForList("SELECT application_id FROM form_workspace WHERE member_id=? AND target_id=?",String.class,owner,key);
      if(!prior.isEmpty())return prior.getFirst();
      if(jdbc.queryForObject("SELECT COUNT(*) FROM form_workspace WHERE member_id=? AND created_at>?",Integer.class,owner,Timestamp.from(clock.instant().minusSeconds(3600)))>=10)
        throw new Failure(429,"FORM_WORKSPACE_RATE_LIMITED");
      try {jdbc.update("INSERT INTO form_workspace_target(target_id,posting_ref,source_posting,source_position,application_url,title,position_name,created_at) VALUES(?,?,?,?,?,?,?,?)",
          key,hash(List.of("posting",posting)),posting,position,target.get("applicationUrl"),target.get("title"),target.get("positionName"),now());}
      catch(DuplicateKeyException existing){ /* 동일 공개 대상 참조 재사용 */ }
      String fresh=UUID.randomUUID().toString();
      jdbc.update("INSERT INTO form_workspace(application_id,member_id,target_id,state,created_at,updated_at) VALUES(?,?,?,'created',?,?)",fresh,owner,key,now(),now());return fresh;
    });return get(owner,id);
  }
  public Map<String,Object> get(long owner,String id){
    Row r=own(owner,id,false);var out=new LinkedHashMap<String,Object>();
    out.put("applicationId",r.id);out.put("postingRef",r.postingRef);out.put("positionRef",r.target);
    out.put("sourcePosting",r.posting);out.put("sourcePosition",r.position);out.put("title",r.title);out.put("positionName",r.name);
    out.put("applicationUrl",r.url);out.put("state",r.state);out.put("hasSession",r.session!=null);
    var observation=observation(r);
    out.put("observation",observation);
    out.put("questionCache",questionCache(r,observation));
    out.put("generationAuthorized",false);out.put("submissionAuthorized",false);return out;
  }
  Map<String,Object> observation(Row r){
    return r.observation==null?null:FormObservationValidator.read(jdbc.queryForObject(
        "SELECT payload FROM private_form_observation WHERE observation_id=? AND application_id=?",String.class,r.observation,r.id));
  }
  Map<String,Object> questionCache(Row r,Map<String,Object> observation){
    boolean unchanged=r.observation!=null && "observed_partial".equals(r.state)
        && jdbc.queryForObject("SELECT binding_revision FROM private_form_observation WHERE observation_id=? AND application_id=?",Long.class,r.observation,r.id)+1==r.revision;
    return QuestionCachePolicy.describe(observation,unchanged,clock.instant());
  }
  Map<String,Object> session(Row r){if(r.session==null)throw new Failure(409,"SITE_SESSION_REQUIRED");return Map.of("ownerId",String.valueOf(r.owner),"sessionId",r.session);}
  void current(Row r){if(!r.target.equals(hash(gateway.target(r.posting,r.position))))throw new Failure(409,"SOURCE_POSITION_CHANGED");}
  public Map<String,Object> open(long owner,String id){
    enabled();Row r=own(owner,id,false);current(r);
    FormWorkspaceGateway.allowedUrl(r.url);
    var result=gateway.runner("open",Map.of("ownerId",String.valueOf(owner),"applicationId",id,"url",r.url));
    String session=(String)result.get("sessionId");UUID.fromString(session);
    tx.execute(s->{Row latest=own(owner,id,true);if(latest.revision!=r.revision)throw new Failure(409,"FORM_WORKSPACE_CHANGED");
      jdbc.update("UPDATE form_workspace SET session_id=?,revision=revision+1,state='opened',updated_at=? WHERE application_id=?",session,now(),id);return null;});
    return result;
  }
  public Map<String,Object> screen(long owner,String id){enabled();var r=own(owner,id,false);FormWorkspaceGateway.allowedUrl(r.url);return gateway.runner("screen",session(r));}
  public Map<String,Object> command(long owner,String id,Map<String,Object> envelope){
    enabled();if(json(envelope).length()>30000)throw new Failure(413,"COMMAND_TOO_LARGE");
    // 먼저 revision을 올려 이전 화면 관찰이 뒤늦게 저장되는 것을 막는다.
    Row r=tx.execute(s->{Row row=own(owner,id,true);FormWorkspaceGateway.allowedUrl(row.url);session(row);jdbc.update("UPDATE form_workspace SET revision=revision+1,state='opened',updated_at=? WHERE application_id=?",now(),id);return row;});
    var body=new LinkedHashMap<>(session(r));body.put("envelope",envelope);return gateway.runner("command",body);
  }
  public Map<String,Object> revoke(long owner,String id){
    Row r=own(owner,id,false);FormWorkspaceGateway.allowedUrl(r.url);gateway.runner("forget",Map.of("ownerId",String.valueOf(owner),"url",r.url));
    tx.execute(s->{Row latest=own(owner,id,true);if(latest.revision!=r.revision)throw new Failure(409,"FORM_WORKSPACE_CHANGED");
      jdbc.update("UPDATE form_workspace SET session_id=NULL,revision=revision+1,state='closed',updated_at=? WHERE application_id=?",now(),id);return null;});return Map.of("state","closed");
  }
  @SuppressWarnings("unchecked")
  public Map<String,Object> capture(long owner,String id,boolean confirmed){
    enabled();if(!confirmed)throw new Failure(422,"CURRENT_POSITION_CONFIRMATION_REQUIRED");
    Row r=own(owner,id,false);FormWorkspaceGateway.allowedUrl(r.url);session(r);current(r);Instant issued=clock.instant();String job=UUID.randomUUID().toString();
    var raw=gateway.runner("capture",session(r));
    if(!"authenticated".equals(raw.get("access")))return Map.of("status",raw.get("access"),"stored",false);
    var choices=(List<?>)raw.get("selections");String branch=hash(List.of(r.target,choices,raw.get("pageHash")));
    var app=Map.<String,Object>of("application_ref",id,"owner_id",String.valueOf(owner),"posting_ref",r.postingRef,"position_ref",r.target,"branch_ref",branch);
    var ctx=new LinkedHashMap<String,Object>(app);ctx.remove("owner_id");ctx.put("principal_id",String.valueOf(owner));
    ctx.put("current_form_revision",null);ctx.put("current_form_sha256",null);ctx.put("observation_accepted",false);ctx.put("coverage_verified",false);
    ctx.put("verified_evidence_refs",List.of());ctx.put("verified_field_refs",List.of());
    var binding=new LinkedHashMap<String,Object>();binding.put("contract_version","central-form-binding.v1");binding.put("binding_ref",id);
    binding.put("binding_revision",String.valueOf(r.revision));binding.put("application",app);binding.put("runner_job_ref",job);binding.put("session_ref",r.session);
    binding.put("source_key",r.posting);binding.put("source_position_key",r.position);binding.put("application_url",r.url);
    binding.put("issued_at",issued.toString());binding.put("expires_at",issued.plusSeconds(300).toString());binding.put("selections",choices);
    binding.put("expected_stage_refs",List.of("current"));binding.put("field_kinds",Map.of());binding.put("context",ctx);
    var capture=new LinkedHashMap<String,Object>();capture.put("contract_version","session-form-capture.v1");capture.put("capture_ref",job);
    capture.put("runner_job_ref",job);capture.put("owner_id",String.valueOf(owner));capture.put("session_ref",r.session);
    capture.put("source_key",r.posting);capture.put("source_position_key",r.position);capture.put("application_url",r.url);
    capture.put("observed_at",raw.get("observedAt"));capture.put("access","authenticated");capture.put("selections",choices);
    var stage=new LinkedHashMap<>((Map<String,Object>)raw.get("stage"));stage.put("stage_ref","current");capture.put("stages",List.of(stage));
    capture.put("unread_reasons",List.of("USER_CONFIRMED_CURRENT_PAGE","OTHER_STEPS_NOT_OBSERVED"));
    var prepared=gateway.prepare(Map.of("capture",capture,"binding",binding,"principalId",String.valueOf(owner),"runnerJobRef",job));
    if(!"prepared".equals(prepared.get("status")))return Map.of("status",prepared.get("status"),"stored",false,"issues",prepared.get("issues"));
    var request=(Map<String,Object>)prepared.get("request");var snapshot=(Map<String,Object>)request.get("snapshot");
    if(!"private".equals(snapshot.get("visibility"))||!String.valueOf(owner).equals(snapshot.get("owner_id"))||!app.equals(request.get("application")))throw new Failure(502,"FORM_PREPARE_TARGET_MISMATCH");
    // 별도 검수 전 원문 메타데이터와 사전검사 결과를 같이 보존한다. 입력 답변은 포함하지 않는다.
    var saved=Map.of("request",request,"preflight",prepared.get("preflight"),"capture",capture,"authenticationBasis",raw.get("authenticationBasis"));
    String payload=json(saved),digest=FormObservationValidator.hash(payload);
    if(payload.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>2_000_000)throw new Failure(413,"FORM_TOO_LARGE");
    current(r);
    tx.execute(s->{
      jdbc.queryForList("SELECT id FROM app_member WHERE id=? FOR UPDATE",owner);
      Row latest=own(owner,id,true);
      if(latest.revision!=r.revision||!r.session.equals(latest.session)||clock.instant().isAfter(issued.plusSeconds(300)))throw new Failure(409,"FORM_WORKSPACE_CHANGED");
      if(jdbc.queryForObject("SELECT COUNT(*) FROM private_form_observation o JOIN form_workspace w ON w.application_id=o.application_id WHERE w.member_id=? AND o.created_at>?",Integer.class,owner,Timestamp.from(clock.instant().minusSeconds(3600)))>=30)
        throw new Failure(429,"FORM_WORKSPACE_RATE_LIMITED");
      jdbc.update("INSERT INTO private_form_observation(observation_id,application_id,binding_revision,payload,created_at) VALUES(?,?,?,?,?)",digest,id,r.revision,payload,now());
      jdbc.update("UPDATE form_workspace SET observation_id=?,revision=revision+1,state='observed_partial',updated_at=? WHERE application_id=?",digest,now(),id);return null;});
    return Map.of("status","stored","stored",true,"application",get(owner,id));
  }
}
