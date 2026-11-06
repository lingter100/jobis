package com.jobis.api.formobservation;

import java.sql.Timestamp;
import java.util.*;
import org.springframework.stereotype.Service;

@Service
public class LocalQuestionService {
  private final FormWorkspaceService work;
  public LocalQuestionService(FormWorkspaceService work){this.work=work;}
  public Map<String,Object> request(long owner,String id){
    return request(owner,id,false);
  }
  Map<String,Object> request(long owner,String id,boolean generic){
    work.enabled();var before=work.own(owner,id,false);work.current(before);
    if(generic)WebActionInput.origin(before.url(),false);else LgQuestionValidator.notice(before.url());
    return work.tx.execute(tx->{
      // PC 작업과 기존 브리지 모두 회원→양식 순서로 잠근다.
      if(work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty())
        throw new FormWorkspaceService.Failure(401,"AUTHENTICATION_REQUIRED");
      var latest=work.own(owner,id,true);
      if(latest.revision()!=before.revision())throw new FormWorkspaceService.Failure(409,"FORM_WORKSPACE_CHANGED");
      var issued=work.clock.instant();
      if(work.jdbc.queryForObject("SELECT COUNT(*) FROM local_question_request q JOIN form_workspace w ON w.application_id=q.application_id WHERE w.member_id=? AND q.created_at>?",Integer.class,owner,Timestamp.from(issued.minusSeconds(3600)))>=30)
        throw new FormWorkspaceService.Failure(429,"FORM_WORKSPACE_RATE_LIMITED");
      String request=UUID.randomUUID().toString();long revision=latest.revision()+1;
      work.jdbc.update("UPDATE form_workspace SET revision=?,state='collecting_questions',updated_at=? WHERE application_id=?",revision,work.now(),id);
      work.jdbc.update("INSERT INTO local_question_request(request_id,application_id,binding_revision,expires_at,created_at) VALUES(?,?,?,?,?)",request,id,revision,Timestamp.from(issued.plusSeconds(600)),work.now());
      return Map.<String,Object>of("requestId",request,"applicationId",id,"applicationUrl",latest.url(),"expiresAt",issued.plusSeconds(600).toString());
    });
  }
  record Request(long revision,java.time.Instant issued,java.time.Instant expires,String hash){}
  Request find(String id,String request,boolean lock){
    var rows=work.jdbc.query("SELECT * FROM local_question_request WHERE request_id=? AND application_id=?"+(lock?" FOR UPDATE":""),
      (r,n)->new Request(r.getLong("binding_revision"),r.getTimestamp("created_at").toInstant(),r.getTimestamp("expires_at").toInstant(),r.getString("result_hash")),request,id);
    if(rows.isEmpty())throw new FormWorkspaceService.Failure(404,"LOCAL_QUESTION_REQUEST_NOT_FOUND");return rows.getFirst();
  }
  public Map<String,Object> result(long owner,String id,String request,byte[] bytes){
    return result(owner,id,request,bytes,false,false);
  }
  Map<String,Object> result(long owner,String id,String request,byte[] bytes,boolean generic,boolean authenticated){
    work.enabled();var before=work.own(owner,id,false);var issued=find(id,request,false);
    var value=generic?GenericQuestionValidator.validate(bytes,request,before.url(),issued.issued(),work.clock.instant())
        :LgQuestionValidator.validate(bytes,request,before.url(),issued.issued(),work.clock.instant());
    String inputHash=FormWorkspaceService.hash(value);
    work.current(before);
    return work.tx.execute(tx->{var latest=work.own(owner,id,true);var state=find(id,request,true);
      if(state.hash()!=null){if(!state.hash().equals(inputHash))throw new FormWorkspaceService.Failure(409,"LOCAL_QUESTION_RESULT_CONFLICT");
        return Map.<String,Object>of("stored",true,"replayed",true,"application",work.get(owner,id));}
      if(!work.clock.instant().isBefore(state.expires()))throw new FormWorkspaceService.Failure(409,"LOCAL_QUESTION_REQUEST_EXPIRED");
      if(latest.revision()!=state.revision())throw new FormWorkspaceService.Failure(409,"FORM_WORKSPACE_CHANGED");
      var saved=new LinkedHashMap<String,Object>();saved.put("contractVersion",generic?"generic-question-observation.v1":"private-lg-question-observation.v1");
      saved.put("applicationId",id);saved.put("ownerId",String.valueOf(owner));saved.put("positionRef",latest.target());
      saved.put("collection",value);saved.put("reviewApproved",false);saved.put("coverageVerified",false);
      if(generic)saved.put("includeAuthenticated",authenticated);
      saved.put("noQuestionsConfirmed",false);saved.put("generationAuthorized",false);saved.put("submissionAuthorized",false);
      saved.put("unreadReasons",generic?genericReasons(value):value.containsKey("formMetadata")
        ?List.of("PERSONAL_CONDITIONS_AND_LATER_STEPS_NOT_OBSERVED","REQUIRED_NOT_PROVIDED","METADATA_ONLY_FOR_EXPLICIT_SECTOR_IDS")
        :List.of("PERSONAL_CONDITIONS_AND_LATER_STEPS_NOT_OBSERVED","LENGTH_AND_REQUIRED_NOT_PROVIDED"));
      String payload=FormWorkspaceService.json(saved),hash=FormObservationValidator.hash(payload);
      work.jdbc.update("INSERT INTO private_form_observation(observation_id,application_id,binding_revision,payload,created_at) VALUES(?,?,?,?,?)",hash,id,state.revision(),payload,work.now());
      work.jdbc.update("UPDATE local_question_request SET result_hash=? WHERE request_id=?",inputHash,request);
      work.jdbc.update("UPDATE form_workspace SET observation_id=?,revision=revision+1,state='observed_partial',updated_at=? WHERE application_id=?",hash,work.now(),id);
      return Map.<String,Object>of("stored",true,"replayed",false,"application",work.get(owner,id));
    });
  }
  private List<String> genericReasons(Map<String,Object> value){
    var reasons=new LinkedHashSet<String>();reasons.add("CONDITIONAL_AND_OTHER_STEPS_NOT_VERIFIED");
    for(Object reason:(List<?>)value.get("unreadReasons"))reasons.add((String)reason);return List.copyOf(reasons);
  }
}
