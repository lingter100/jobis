package com.jobis.api.formobservation;

import static com.jobis.api.formobservation.DraftApprovalInput.*;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 입력 허가와 다른 승인이다. PC의 저장본 대조 보고를 독립 서버 검증으로 표시하지 않는다. */
@Service
public class DraftApprovalService {
  private final FormWorkspaceService work;
  private final PcQuestionService devices;
  private final MaterialPreviewService materials;
  private final ObjectMapper json;
  private final DraftRecheckService rechecks;
  private final InputStepLinks steps;
  private final InterruptedDraftSource interrupted;
  public DraftApprovalService(FormWorkspaceService work,PcQuestionService devices,MaterialPreviewService materials,ObjectMapper json,DraftRecheckService rechecks,InputStepLinks steps) {
    this.work=work;this.devices=devices;this.materials=materials;this.json=json;this.rechecks=rechecks;this.steps=steps;
    this.interrupted=new InterruptedDraftSource(work,materials,json);
  }
  private static void require(boolean value,int status,String code){if(!value)throw new FormWorkspaceService.Failure(status,code);}
  private Instant now(){return work.clock.instant();}
  private void owner(long owner,String expected){require(String.valueOf(owner).equals(expected),409,"ACCOUNT_CHANGED");}
  private void lock(long owner){work.enabled();require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),401,"AUTHENTICATION_REQUIRED");}
  private Map<String,Object> map(Object value){return json.readValue(json.writeValueAsString(value),Map.class);}
  private record Row(String id,long owner,String device,String job,Prepare preparation,String preparationHash,String state,
      String grant,String grantHash,String selection,String previewHash,String approvalRequestHash,String consumeHash,String result,String resultHash,Instant expires) {}
  private Row row(long owner,String id){
    var rows=work.jdbc.query("SELECT * FROM automation_draft_preparation WHERE id=? AND member_id=?",(r,n)->new Row(r.getString("id"),r.getLong("member_id"),r.getString("device_id"),r.getString("input_job_id"),
        json.readValue(r.getString("preparation_json"),Prepare.class),r.getString("preparation_hash"),r.getString("state"),r.getString("grant_json"),r.getString("grant_hash"),r.getString("selection_json"),r.getString("preview_hash"),
        r.getString("approval_request_hash"),r.getString("consume_hash"),r.getString("result_json"),r.getString("result_hash"),r.getTimestamp("expires_at").toInstant()),id,owner);
    require(!rows.isEmpty(),404,"DRAFT_PREPARATION_NOT_FOUND");return rows.getFirst();
  }
  private void state(Row row,String state){work.jdbc.update("UPDATE automation_draft_preparation SET state=?,updated_at=? WHERE id=?",state,Timestamp.from(now()),row.id);}
  private Row expire(Row row){
    if(Set.of("awaiting_approval","approved","consumed").contains(row.state)&&!now().isBefore(row.expires)){
      state(row,row.state.equals("consumed")?"needs_review":"expired");return row(row.owner,row.id);
    }return row;
  }
  private Map<String,Object> view(Row row){
    var result=new LinkedHashMap<String,Object>();result.put("id",row.id);result.put("ownerId",String.valueOf(row.owner));result.put("deviceId",row.device);result.put("inputJobId",row.job);
    result.put("state",row.state);result.put("preparation",row.preparation);result.put("preparationHash",row.preparationHash);
    result.put("approval",row.grant==null?null:FormObservationValidator.read(row.grant));result.put("approvalHash",row.grantHash);
    result.put("expiresAt",row.expires.toString());result.put("result",row.result==null?null:FormObservationValidator.read(row.result));
    var source=source(row.owner,row.job);var target=FormObservationValidator.read((String)source.get("target_json"));
    result.put("applicationUrl",steps.url(row.job,(String)target.get("applicationUrl")));result.put("postingId",source.get("posting_id"));result.put("positionId",source.get("position_id"));
    result.put("savedInSite",Set.of("saved_verified","saved_reference_verified").contains(row.state));
    result.put("scope",row.preparation.adapterId().equals("fairy-step.v1")?"fairy_approved_fields":row.preparation.adapterId().equals("lg-introduces.v1")?"lg_introductions_only":row.preparation.adapterId().equals("mrs-step.v1")?"mrs_approved_step":"autoever_approved_fields");
    result.put("fileVerification",row.preparation.questions().stream().anyMatch(q->"FILE_REFERENCE".equals(q.kind()))?"server_reference":"not_applicable");
    result.put("submissionAuthorized",false);rechecks.decorate(row.owner,row.id,result);result.put("nextStep",steps.next(row.owner,row.id));return result;
  }
  private Map<String,Object> source(long owner,String id){
    var rows=work.jdbc.query("SELECT device_id,posting_id,position_id,target_hash,target_json,state,expires_at FROM automation_input_job WHERE id=? AND member_id=?",
        (r,n)->Map.<String,Object>of("device_id",r.getString("device_id"),"posting_id",r.getString("posting_id"),"position_id",r.getString("position_id"),"target_hash",r.getString("target_hash"),"target_json",r.getString("target_json"),"state",r.getString("state"),"expires_at",r.getTimestamp("expires_at")),id,owner);
    require(!rows.isEmpty(),404,"INPUT_JOB_NOT_FOUND");return rows.getFirst();
  }
  /** 같은 PC의 완료된 입력에서만 준비한다. 원문·기기 자격은 목록에 넣지 않는다. */
  public Map<String,Object> poll(String device,String credential){
    long owner=devices.activeOwner(device,credential);
    return work.tx.execute(tx->{lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");
      var drafts=work.jdbc.queryForList("SELECT id FROM automation_draft_preparation WHERE member_id=? AND device_id=? AND state IN ('awaiting_approval','approved','consumed') ORDER BY created_at LIMIT 20",String.class,owner,device)
          .stream().map(id->expire(row(owner,id))).filter(r->Set.of("awaiting_approval","approved","consumed").contains(r.state)).map(this::view).toList();
      var candidates=new ArrayList<Map<String,Object>>();
      var sources=work.jdbc.query("SELECT j.id,j.target_json,j.expires_at FROM automation_input_job j LEFT JOIN automation_draft_preparation d ON d.input_job_id=j.id WHERE j.member_id=? AND j.device_id=? AND j.state='input_verified' AND j.expires_at>? AND d.id IS NULL ORDER BY j.created_at DESC LIMIT 20",
          (r,n)->Map.<String,Object>of("id",r.getString("id"),"target_json",r.getString("target_json"),"expires_at",r.getTimestamp("expires_at")),owner,device,Timestamp.from(now()));
      for(var source:sources){var target=FormObservationValidator.read((String)source.get("target_json"));Object url=target.get("applicationUrl");
        if(url instanceof String value&&value.matches("https://careers\\.lg\\.com/apply/detail\\?id=[1-9][0-9]{0,9}"))candidates.add(Map.of("inputJobId",source.get("id"),"applicationUrl",value,"expiresAt",((Timestamp)source.get("expires_at")).toInstant().toString()));
      }
      return Map.of("drafts",drafts,"candidates",candidates);
    });
  }
  private Map<String,Object> target(Map<String,Object> source){return work.gateway.materialTarget((String)source.get("posting_id"),(String)source.get("position_id"));}
  private void currentSource(Map<String,Object> source,Map<String,Object> target){require(source.get("target_hash").equals(FormWorkspaceService.hash(target)),409,"DRAFT_TARGET_CHANGED");}
  private Map<String,Object> before(Prepare input){
    var result=map(input.before());result.put("fields",input.before().fields().stream().sorted(Comparator.comparing(Field::key)).map(this::map).toList());return result;
  }
  private void validatePreparation(Prepare input,Map<String,Object> source,Map<String,Object> target,String device){
    require(source.get("device_id").equals(device),422,"DRAFT_SOURCE_JOB_INVALID");
    if(input.recovery()==null){
      require("input_verified".equals(source.get("state")),422,"DRAFT_SOURCE_JOB_INVALID");
      require(now().isBefore(((Timestamp)source.get("expires_at")).toInstant()),409,"DRAFT_SOURCE_EXPIRED");
    }else interrupted.validate(input,interrupted.read(Long.parseLong(input.expectedOwnerId()),device,input.inputJobId().toString(),target));
    currentSource(source,target);
    String url=steps.url(input.inputJobId().toString(),(String)target.get("applicationUrl"));boolean autoever=input.adapterId().equals("autoever-application.v1"),mrs=input.adapterId().equals("mrs-step.v1"),fairy=input.adapterId().equals("fairy-step.v1");
    steps.check(input.inputJobId().toString(),Long.parseLong(input.expectedOwnerId()));
    require(url!=null&&(fairy?url.matches("https://kimm\\.fairy\\.im/application/application-forms/[1-9][0-9]{0,9}\\?page=(?:0|[1-9]|1[0-9])"):mrs?url.matches("https://wins21\\.recruiter\\.co\\.kr/v1/applicant/resume-form/[1-9][0-9]{0,9}\\?step=[1-4]"):autoever?url.matches("https://career\\.hyundai-autoever\\.com/ko/o/[1-9][0-9]{0,9}/apply"):
        url.matches("https://careers\\.lg\\.com/apply/detail\\?id=[1-9][0-9]{0,9}")),422,"DRAFT_ADAPTER_UNSUPPORTED");
    String notice=(mrs||fairy)?url.substring(url.lastIndexOf('/')+1,url.indexOf('?')):autoever?url.split("/")[5]:url.substring(url.lastIndexOf('=')+1);
    require(!fairy||Integer.parseInt(url.substring(url.lastIndexOf('=')+1))+1==Long.parseLong(input.sectorId()),422,"DRAFT_SITE_TARGET_MISMATCH");
    require(!autoever||notice.equals(input.sectorId()),422,"DRAFT_SITE_TARGET_MISMATCH");
    require(!mrs||url.endsWith("?step="+input.sectorId()),422,"DRAFT_SITE_TARGET_MISMATCH");
    require(input.before().targetSha256().equals(FormWorkspaceService.hash(List.of(input.adapterId(),notice,input.sectorId()))),422,"DRAFT_SITE_TARGET_MISMATCH");
    var keys=input.before().fields().stream().map(Field::key).toList();var questions=input.questions().stream().map(Question::key).toList();
    require(new HashSet<>(keys).size()==keys.size()&&new HashSet<>(questions).size()==questions.size()&&new HashSet<>(keys).equals(new HashSet<>(questions)),422,"DRAFT_FIELDS_MISMATCH");
    require(input.questions().stream().allMatch(q->q.minLength()==null||q.maxLength()==null||q.minLength()<=q.maxLength()),422,"DRAFT_LENGTH_INVALID");
    for(var q:input.questions()) {
      require(fairy?q.key().matches("fairy-[a-f0-9]{24}"):mrs?q.key().matches("mrs-[a-f0-9]{24}"):!q.key().startsWith("mrs-")&&!q.key().startsWith("fairy-"),422,"DRAFT_FIELDS_MISMATCH");
      var field=input.before().fields().stream().filter(f->f.key().equals(q.key())).findFirst().orElseThrow();
      boolean file="FILE_REFERENCE".equals(q.kind());
      require((q.siteSelectionSha256()==null)==(field.siteSelectionSha256()==null)
          &&(q.siteSelectionSha256()==null||fairy&&!file&&field.kind().equals("TEXT")),422,"DRAFT_SEARCH_PROOF_INVALID");
      if(file) require((autoever||mrs||fairy)&&field.kind().equals("FILE_REFERENCE")&&field.size()!=null&&q.size()!=null&&q.sourceSha256()!=null&&q.referenceSha256()!=null
          &&q.minLength()==null&&q.maxLength()==null&&(fairy?("EMPLOYMENT_PROOF".equals(q.purpose())||input.sectorId().equals("4")&&"CERTIFICATE".equals(q.purpose())):mrs?(input.sectorId().equals("1")&&"PHOTO".equals(q.purpose())||input.sectorId().equals("2")&&("TRANSCRIPT".equals(q.purpose())||"GRADUATION".equals(q.purpose()))):
          ((q.key().equals("file-resume")&&"RESUME".equals(q.purpose()))||(q.key().equals("file-cover-letter")&&"COVER_LETTER".equals(q.purpose())))),422,"DRAFT_FILE_PROOF_INVALID");
      else require(field.kind().equals("TEXT")&&field.size()==null&&(fairy|| (mrs?!input.sectorId().equals("1"):q.key().startsWith("question-")))&&q.purpose()==null&&q.sourceSha256()==null&&q.referenceSha256()==null&&q.size()==null,
          422,"DRAFT_FIELDS_MISMATCH");
    }
  }
  public Map<String,Object> prepare(String device,String credential,Prepare input){
    long owner=devices.activeOwner(device,credential);owner(owner,input.expectedOwnerId());var target=target(source(owner,input.inputJobId().toString()));String body=FormWorkspaceService.json(map(input)),digest=FormObservationValidator.hash(body);
    return work.tx.execute(tx->{lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");
      if(!work.jdbc.queryForList("SELECT id FROM automation_draft_preparation WHERE id=?",String.class,input.id().toString()).isEmpty()){
        var prior=row(owner,input.id().toString());require(prior.device.equals(device)&&prior.preparationHash.equals(digest),409,"DRAFT_PREPARATION_CONFLICT");return view(expire(prior));
      }
      var source=source(owner,input.inputJobId().toString());validatePreparation(input,source,target,device);
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_draft_preparation WHERE input_job_id=?",Integer.class,input.inputJobId().toString())==0,409,"DRAFT_JOB_ALREADY_PREPARED");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_draft_preparation WHERE member_id=? AND created_at>?",Integer.class,owner,Timestamp.from(now().minusSeconds(3600)))<60,429,"DRAFT_RATE_LIMITED");
      Instant expires=now().plusSeconds(600),sourceExpiry=((Timestamp)source.get("expires_at")).toInstant();if(input.recovery()==null&&expires.isAfter(sourceExpiry))expires=sourceExpiry;
      work.jdbc.update("INSERT INTO automation_draft_preparation(id,member_id,device_id,input_job_id,preparation_json,preparation_hash,state,created_at,updated_at,expires_at) VALUES(?,?,?,?,?,?,'awaiting_approval',?,?,?)",
          input.id().toString(),owner,device,input.inputJobId().toString(),body,digest,Timestamp.from(now()),Timestamp.from(now()),Timestamp.from(expires));return view(row(owner,input.id().toString()));
    });
  }
  public Map<String,Object> recoverySource(String device,String credential,String job){
    long owner=devices.activeOwner(device,credential);var target=target(source(owner,job));
    return work.tx.execute(tx->{lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");steps.check(job,owner);
      return interrupted.read(owner,device,job,target);});
  }
  public Map<String,Object> get(long owner,String id){return work.tx.execute(tx->{lock(owner);return view(expire(row(owner,id)));});}
  public List<Map<String,Object>> list(long owner){return work.tx.execute(tx->{lock(owner);return work.jdbc.queryForList("SELECT id FROM automation_draft_preparation WHERE member_id=? ORDER BY created_at DESC LIMIT 20",String.class,owner).stream().map(id->view(expire(row(owner,id)))).toList();});}
  @SuppressWarnings("unchecked")
  private Map<String,Map<String,Object>> selected(Row row,Approve input,Map<String,Object> target){
    steps.check(row.job,row.owner);
    owner(row.owner,input.expectedOwnerId());owner(row.owner,input.selection().expectedOwnerId());var source=source(row.owner,row.job);currentSource(source,target);
    if(row.preparation.recovery()!=null)interrupted.validate(row.preparation,interrupted.read(row.owner,row.device,row.job,target));
    require(source.get("posting_id").equals(input.selection().postingId())&&source.get("position_id").equals(input.selection().positionId()),422,"DRAFT_TARGET_MISMATCH");
    boolean autoever=row.preparation.adapterId().equals("autoever-application.v1"),mrs=row.preparation.adapterId().equals("mrs-step.v1"),fairy=row.preparation.adapterId().equals("fairy-step.v1");
    require((autoever||mrs||fairy||input.selection().files().isEmpty())&&(mrs||fairy||input.selection().profile().isEmpty()),422,"DRAFT_SCOPE_UNSUPPORTED");
    var preview=materials.resolve(row.owner,input.selection(),target);
    require("ready_for_field_review".equals(preview.get("status")),422,"MATERIAL_REVIEW_REQUIRED");require(input.previewHash().equals(preview.get("previewHash")),409,"MATERIAL_PREVIEW_CHANGED");
    var candidates=new HashMap<String,Map<String,Object>>();for(var item:(List<Map<String,Object>>)preview.get("materials"))candidates.put((String)item.get("materialRef"),item);
    var bound=new LinkedHashMap<String,Map<String,Object>>();
    require(input.bindings().size()==row.preparation.questions().size(),422,"DRAFT_BINDINGS_INCOMPLETE");
    for(var binding:input.bindings()){
      var question=row.preparation.questions().stream().filter(q->q.key().equals(binding.key())).findFirst().orElseThrow(()->new FormWorkspaceService.Failure(422,"DRAFT_FIELD_UNKNOWN"));
      var material=candidates.get(binding.materialRef());require(material!=null,422,"DRAFT_MATERIAL_INVALID");
      if(row.preparation.recovery()!=null){
        var recovered=row.preparation.recovery().fields().stream().filter(f->f.key().equals(binding.key())).findFirst();
        if(recovered.isPresent())require(recovered.get().materialRef().equals(binding.materialRef())&&recovered.get().sha256().equals(material.get("sha256")),409,"DRAFT_RECOVERY_RECEIPT_MISMATCH");
      }
      if("FILE_REFERENCE".equals(question.kind())) {
        require((autoever||mrs||fairy)&&"file".equals(material.get("kind"))&&question.purpose().equals(material.get("purpose")),422,"DRAFT_FILE_PURPOSE_MISMATCH");
        var file=(Map<?,?>)material.get("file");
        require(file!=null&&question.sourceSha256().equals(file.get("sha256"))&&file.get("sizeBytes") instanceof Number size&&question.size()==size.longValue(),422,"DRAFT_FILE_SOURCE_CHANGED");
      }else {
        require(fairy?("profile".equals(material.get("kind"))||"answer".equals(material.get("kind"))):mrs?(!row.preparation.sectorId().equals("4")?"profile".equals(material.get("kind")):"answer".equals(material.get("kind"))):"answer".equals(material.get("kind")),422,"DRAFT_MATERIAL_INVALID");
        String text=(String)material.get("text");require(!text.contains("\r")&&(question.minLength()==null||text.length()>=question.minLength())&&(question.maxLength()==null||text.length()<=question.maxLength()),422,"DRAFT_ANSWER_LENGTH_OR_FORMAT");
      }
      require(bound.put(binding.key(),material)==null,422,"DRAFT_BINDING_DUPLICATE");
    }return bound;
  }
  public Map<String,Object> approve(long owner,String id,Approve input){
    owner(owner,input.expectedOwnerId());var target=target(source(owner,row(owner,id).job));String requestHash=FormWorkspaceService.hash(map(input));
    return work.tx.execute(tx->{lock(owner);var row=expire(row(owner,id));
      if(row.approvalRequestHash!=null){require(row.approvalRequestHash.equals(requestHash),409,"DRAFT_APPROVAL_CONFLICT");return view(row);}
      require(row.state.equals("awaiting_approval"),409,"DRAFT_STATE_CHANGED");require(row.preparationHash.equals(input.preparationHash()),409,"DRAFT_PREPARATION_CHANGED");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM pc_question_device WHERE device_id=? AND member_id=? AND state='active' AND expires_at>?",Integer.class,row.device,owner,Timestamp.from(now()))==1,409,"DRAFT_DEVICE_INACTIVE");
      var bound=selected(row,input,target);var before=before(row.preparation);var after=new LinkedHashMap<>(before);
      after.put("fields",bound.entrySet().stream().sorted(Map.Entry.comparingByKey()).map(e->{
        var question=row.preparation.questions().stream().filter(q->q.key().equals(e.getKey())).findFirst().orElseThrow();
        if("FILE_REFERENCE".equals(question.kind()))return Map.<String,Object>of("key",e.getKey(),"kind","FILE_REFERENCE","sha256",question.referenceSha256(),"size",question.size());
        var field=new LinkedHashMap<String,Object>(Map.<String,Object>of("key",e.getKey(),"kind","TEXT","sha256",e.getValue().get("sha256")));
        if(question.siteSelectionSha256()!=null)field.put("siteSelectionSha256",question.siteSelectionSha256());
        return (Map<String,Object>)field;
      }).toList());
      var grant=Map.of("id",row.id,"ownerId",String.valueOf(owner),"adapterId",row.preparation.adapterId(),"expiresAt",row.expires.toString(),"before",before,"after",after);
      work.jdbc.update("UPDATE automation_draft_preparation SET state='approved',grant_json=?,grant_hash=?,selection_json=?,preview_hash=?,approval_request_hash=?,updated_at=? WHERE id=?",
          FormWorkspaceService.json(grant),FormWorkspaceService.hash(grant),FormWorkspaceService.json(map(input)),input.previewHash(),requestHash,Timestamp.from(now()),id);return view(row(owner,id));
    });
  }
  private Row deviceRow(long owner,String device,String credential,String id){lock(owner);require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");var row=expire(row(owner,id));require(row.device.equals(device),403,"DRAFT_DEVICE_MISMATCH");return row;}
  public Map<String,Object> consume(String device,String credential,String id,Consume input){
    long owner=devices.activeOwner(device,credential);var target=target(source(owner,row(owner,id).job));
    return work.tx.execute(tx->{var row=deviceRow(owner,device,credential,id);require(row.state.equals("approved"),409,"DRAFT_ALREADY_CONSUMED_OR_STOPPED");require(row.grantHash.equals(input.approvalHash()),409,"DRAFT_APPROVAL_CHANGED");
      var bound=selected(row,json.readValue(row.selection,Approve.class),target);byte[] random=new byte[32];new SecureRandom().nextBytes(random);String token=HexFormat.of().formatHex(random);
      work.jdbc.update("UPDATE automation_draft_preparation SET state='consumed',consume_hash=?,updated_at=? WHERE id=?",FormObservationValidator.hash(token),Timestamp.from(now()),id);
      return Map.of("preparation",view(row(owner,id)),"consumeToken",token,"materials",bound.entrySet().stream().map(e->Map.of("key",e.getKey(),"material",e.getValue())).toList());});
  }
  private void token(Row row,String token){require(row.consumeHash!=null&&row.consumeHash.equals(FormObservationValidator.hash(token)),409,"DRAFT_CONSUME_TOKEN_INVALID");}
  public Map<String,Object> check(String device,String credential,String id,Lease input){
    long owner=devices.activeOwner(device,credential);var target=target(source(owner,row(owner,id).job));
    return work.tx.execute(tx->{var row=deviceRow(owner,device,credential,id);token(row,input.consumeToken());require(row.state.equals("consumed"),409,"DRAFT_APPROVAL_INACTIVE");selected(row,json.readValue(row.selection,Approve.class),target);return view(row);});
  }
  public Map<String,Object> result(String device,String credential,String id,Result input){
    long owner=devices.activeOwner(device,credential);var pending=row(owner,id);var target=pending.resultHash==null?target(source(owner,pending.job)):null;
    var body=map(input);body.remove("consumeToken");String digest=FormWorkspaceService.hash(body);
    return work.tx.execute(tx->{var row=deviceRow(owner,device,credential,id);token(row,input.consumeToken());
      if(row.resultHash!=null){require(row.resultHash.equals(digest),409,"DRAFT_RESULT_CONFLICT");return view(row);}
      require(row.state.equals("consumed")||row.state.equals("needs_review")&&input.status().equals("needs_review"),409,"DRAFT_APPROVAL_INACTIVE");
      require(row.grantHash.equals(input.approvalSha256()),422,"DRAFT_RESULT_APPROVAL_MISMATCH");
      if(Set.of("saved_verified","saved_reference_verified").contains(input.status())){
        selected(row,json.readValue(row.selection,Approve.class),target);var grant=FormObservationValidator.read(row.grant);
        boolean reference=row.preparation.questions().stream().anyMatch(q->"FILE_REFERENCE".equals(q.kind()));
        require(input.status().equals(reference?"saved_reference_verified":"saved_verified"),422,"DRAFT_VERIFICATION_LEVEL_MISMATCH");
        require(input.reason()==null&&input.fieldsVerified()==row.preparation.questions().size()&&FormWorkspaceService.hash(grant.get("after")).equals(input.manifestSha256()),422,"DRAFT_RESULT_MISMATCH");
      }else require(input.fieldsVerified()==0&&input.manifestSha256()==null&&input.reason()!=null,422,"DRAFT_RESULT_MISMATCH");
      work.jdbc.update("UPDATE automation_draft_preparation SET state=?,result_json=?,result_hash=?,updated_at=? WHERE id=?",input.status(),FormWorkspaceService.json(body),digest,Timestamp.from(now()),id);return view(row(owner,id));});
  }
  public Map<String,Object> revoke(long owner,String id,String expected){owner(owner,expected);return work.tx.execute(tx->{lock(owner);var row=expire(row(owner,id));
    if(Set.of("awaiting_approval","approved","consumed").contains(row.state))state(row,row.state.equals("consumed")?"needs_review":"revoked");return view(row(owner,id));});}
}
