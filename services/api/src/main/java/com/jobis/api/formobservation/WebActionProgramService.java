package com.jobis.api.formobservation;

import com.jobis.api.careermaterial.MaterialService;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 자료 범위 승인은 한 번 받고 실행은 관찰·원문 버전·일회성 행동으로 제한한다. */
@Service
public class WebActionProgramService {
  private final FormWorkspaceService work;
  private final InputJobService jobs;
  private final MaterialPreviewService previews;
  private final WebActionSuggestionService suggestions;
  private final WebActionMaterialResolver resolver;
  private final MaterialService files;
  private final ObjectMapper json;
  private final WebActionRecheckService rechecks;
  private final WebActionCatalogReader catalogs;
  private final WebActionSourceAllocator sourceAllocator;
  private static final List<String> ACTIONS=List.of("click","fill","select","check","upload","done","needs_user_input");
  private static final Pattern DRAFT=Pattern.compile("임시\\s*저장|\\bsave\\s+(?:a\\s+)?draft\\b",Pattern.CASE_INSENSITIVE);
  private static final Pattern CREDENTIAL_RISK=Pattern.compile("비밀번호|인증\\s*(?:번호|코드)|주민\\s*등록|\\b(?:password|captcha)\\b",Pattern.CASE_INSENSITIVE);
  private static final Pattern RISK=Pattern.compile("최종\\s*(?:제출|지원)|제출|지원\\s*완료|결제|삭제|동의|서약|비밀번호|인증\\s*(?:번호|코드)|주민\\s*등록|\\b(?:submit|purchase|checkout|delete|consent|password|captcha)\\b",Pattern.CASE_INSENSITIVE);
  public WebActionProgramService(FormWorkspaceService work,InputJobService jobs,MaterialPreviewService previews,
      WebActionSuggestionService suggestions,WebActionMaterialResolver resolver,MaterialService files,ObjectMapper json,WebActionRecheckService rechecks,WebActionCatalogReader catalogs,WebActionSourceAllocator sourceAllocator) {
    this.work=work;this.jobs=jobs;this.previews=previews;this.suggestions=suggestions;this.resolver=resolver;this.files=files;this.json=json;this.rechecks=rechecks;this.catalogs=catalogs;this.sourceAllocator=sourceAllocator;
  }
  private static void require(boolean ok,int status,String code){if(!ok)throw new FormWorkspaceService.Failure(status,code);}
  private Instant now(){return work.clock.instant();}
  private String canonical(Object value){return FormObservationValidator.canonical(json.convertValue(value,Map.class));}
  private static String hash(String text){return FormObservationValidator.hash(text);}
  private void lock(long owner){require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),401,"AUTHENTICATION_REQUIRED");}
  record Program(String id,String job,long owner,String device,String origin,String targetHash,String requestHash,
      MaterialPreviewService.Input selection,String previewHash,String scopeHash,int maxSteps,String state,Instant expires,Map<String,Object> sourcePolicy,String recoverySourceJob) {}
  private Program readProgram(long owner,String job,String expectedId) {
    var rows=work.jdbc.query("SELECT * FROM automation_action_program WHERE job_id=? AND member_id=?",(r,n)->new Program(
        r.getString("id"),r.getString("job_id"),r.getLong("member_id"),r.getString("device_id"),r.getString("origin"),r.getString("target_hash"),r.getString("request_hash"),
        json.readValue(r.getString("selection_json"),MaterialPreviewService.Input.class),r.getString("preview_hash"),r.getString("material_scope_hash"),r.getInt("max_steps"),r.getString("state"),r.getTimestamp("expires_at").toInstant(),
        r.getString("source_allocation_policy_json")==null?null:FormObservationValidator.read(r.getString("source_allocation_policy_json")),r.getString("recovery_source_job_id")),job,owner);
    require(!rows.isEmpty(),404,"WEB_ACTION_PROGRAM_NOT_FOUND");var row=rows.getFirst();
    require(expectedId==null||row.id.equals(expectedId),409,"WEB_ACTION_PROGRAM_CHANGED");return row;
  }
  private Program program(long owner,String job,String expectedId) {
    var row=readProgram(owner,job,expectedId);
    require(row.state.equals("active")&&now().isBefore(row.expires),409,"WEB_ACTION_PROGRAM_INACTIVE");return row;
  }
  @SuppressWarnings("unchecked")
  private Map<String,Object> current(Program program,InputJobService.ActionProgramContext context) {
    // 추론/원문 조회를 기다리는 동안 취소·만료됐는지 현재 트랜잭션에서 다시 확인한다.
    jobs.actionProgramContext(context.owner(),program.job,context.target());
    require(context.owner()==program.owner&&context.device().equals(program.device)&&context.origin().equals(program.origin)
        &&context.targetHash().equals(program.targetHash),409,"WEB_ACTION_PROGRAM_CHANGED");
    var preview=previews.resolve(program.owner,program.selection,context.target());
    require(program.previewHash.equals(preview.get("previewHash")),409,"MATERIAL_PREVIEW_CHANGED");return preview;
  }
  private Map<String,Object> view(Program program) {
    var result=new LinkedHashMap<String,Object>();result.put("id",program.id);result.put("ownerId",String.valueOf(program.owner));
    result.put("deviceId",program.device);result.put("jobId",program.job);result.put("origin",program.origin);result.put("expiresAt",program.expires.toString());
    result.put("materialScopeHash",program.scopeHash);result.put("allowedActions",ACTIONS);result.put("maxSteps",program.maxSteps);
    if(program.sourcePolicy!=null){result.put("sourceAllocationContract","source-record-allocation.v1");result.put("sourceAllocationPolicy",program.sourcePolicy);}
    if(program.recoverySourceJob!=null)result.put("protocolRecoverySourceJobId",program.recoverySourceJob);
    result.put("inputAuthorized",true);result.put("submissionAuthorized",false);result.putAll(jobs.actionProgramAnchor(program.owner,program.job));return result;
  }
  public Map<String,Object> approve(long owner,String job,WebActionProgramInput.Create input) {
    require(String.valueOf(owner).equals(input.expectedOwnerId())&&input.expectedOwnerId().equals(input.selection().expectedOwnerId()),409,"ACCOUNT_CHANGED");
    var approvalValue=new LinkedHashMap<String,Object>(json.convertValue(input,Map.class));
    if(input.sourceAllocationPolicy()==null)approvalValue.remove("sourceAllocationPolicy");
    if(input.protocolRecoverySourceJobId()==null)approvalValue.remove("protocolRecoverySourceJobId");
    String requestHash=hash(FormObservationValidator.canonical(approvalValue));
    var replay=work.tx.execute(tx->{lock(owner);return priorApproval(owner,job,input,requestHash);});
    if(replay!=null)return replay;
    var target=work.gateway.materialTarget(input.selection().postingId(),input.selection().positionId());
    return work.tx.execute(tx->{lock(owner);
      var raced=priorApproval(owner,job,input,requestHash);if(raced!=null)return raced;
      if(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job WHERE id=?",Integer.class,job)==0)
        jobs.createWithTarget(owner,new InputJobInput.Create(UUID.fromString(job),input.expectedOwnerId(),input.deviceId(),input.selection().postingId(),input.selection().positionId()),target);
      var context=jobs.actionProgramContext(owner,job,target);
      require(jobs.actionProgramSupported(owner,context.device()),409,"WEB_ACTION_DEVICE_UPGRADE_REQUIRED");
      require(context.device().equals(input.deviceId().toString())&&context.posting().equals(input.selection().postingId())&&context.position().equals(input.selection().positionId()),422,"INPUT_TARGET_MISMATCH");
      require(Set.of("queued","observing","awaiting_approval").contains(context.state()),409,"WEB_ACTION_PROGRAM_ALREADY_STARTED");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_approval WHERE observation_id=(SELECT observation_id FROM automation_input_job WHERE id=?) AND state='active'",Integer.class,job)==0,409,"WEB_ACTION_LEGACY_APPROVAL_ACTIVE");
      var preview=previews.resolve(owner,input.selection(),target);
      require("ready_for_field_review".equals(preview.get("status"))&&input.previewHash().equals(preview.get("previewHash")),409,"MATERIAL_PREVIEW_CHANGED");
      String recoverySource=input.protocolRecoverySourceJobId()==null?null:input.protocolRecoverySourceJobId().toString();
      if(recoverySource!=null){var previous=readProgram(owner,recoverySource,null);
        require(!job.equals(recoverySource)&&previous.device.equals(context.device())&&previous.targetHash.equals(context.targetHash())&&previous.origin.equals(context.origin())
            &&previous.selection.postingId().equals(context.posting())&&previous.selection.positionId().equals(context.position())
            &&("https://kimm.fairy.im".equals(context.origin())||WebActionMrsProtocol.recoveryOrigin(context.origin(),(String)context.target().get("applicationUrl"))),422,"WEB_ACTION_RECOVERY_SCOPE_CHANGED");}
      // 실행 프로그램은 작업 승인 시간을 넘지 않는다. 작업 승인 시간과 같게 둔다(ADR-0172).
      Instant expires=now().plusSeconds(InputJobService.APPROVAL_SECONDS);if(expires.isAfter(context.expires()))expires=context.expires();
      var policy=sourceAllocator.policy(owner,input.sourceAllocationPolicy(),(List<Map<String,Object>>)preview.get("materials"));
      var scopeValue=new LinkedHashMap<String,Object>(Map.of("selection",json.convertValue(input.selection(),Map.class),"previewHash",input.previewHash(),"targetHash",context.targetHash()));
      if(policy!=null)scopeValue.put("sourceAllocationPolicy",policy);if(recoverySource!=null)scopeValue.put("protocolRecoverySourceJobId",recoverySource);String scope=FormWorkspaceService.hash(scopeValue);
      work.jdbc.update("INSERT INTO automation_action_program(id,job_id,member_id,device_id,origin,target_hash,request_hash,selection_json,preview_hash,material_scope_hash,allowed_actions_json,max_steps,state,created_at,expires_at,source_allocation_policy_json,recovery_source_job_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?,?,?)",
          input.id().toString(),job,owner,context.device(),context.origin(),context.targetHash(),requestHash,canonical(input.selection()),input.previewHash(),scope,json.writeValueAsString(ACTIONS),input.maxSteps(),Timestamp.from(now()),Timestamp.from(expires),policy==null?null:FormObservationValidator.canonical(policy),recoverySource);
      return view(program(owner,job,input.id().toString()));
    });
  }
  private Map<String,Object> priorApproval(long owner,String job,WebActionProgramInput.Create input,String requestHash) {
    if(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_program WHERE job_id=?",Integer.class,job)==0)return null;
    var existing=readProgram(owner,job,input.id().toString());
    require(existing.requestHash.equals(requestHash),409,"WEB_ACTION_PROGRAM_CONFLICT");
    var result=view(existing);
    if(!existing.state.equals("active")||!now().isBefore(existing.expires)) {
      result.put("inputAuthorized",false);result.put("state",existing.state.equals("active")?"expired":existing.state);
    }
    return result;
  }
  public void revoke(long owner,String job,String expectedOwner) {
    require(String.valueOf(owner).equals(expectedOwner),409,"ACCOUNT_CHANGED");
    work.tx.executeWithoutResult(tx->{lock(owner);var row=readProgram(owner,job,null);
      work.jdbc.update("UPDATE automation_action_program SET state='revoked',revoked_at=? WHERE id=? AND state<>'revoked'",Timestamp.from(now()),row.id);
      jobs.cancel(owner,job,expectedOwner);});
  }
  public Map<String,Object> webState(long owner,String job) {
    return work.tx.execute(tx->{lock(owner);var row=readProgram(owner,job,null);var result=view(row);
      String state=row.state.equals("active")&&!now().isBefore(row.expires)?"expired":row.state;
      result.put("state",state);result.put("inputAuthorized",state.equals("active"));result.put("persisted",false);rechecks.decorate(owner,job,result);return result;
    });
  }
  public Map<String,Object> renew(long owner,String job,WebActionProgramInput.Renew input) {
    require(String.valueOf(owner).equals(input.expectedOwnerId()),409,"ACCOUNT_CHANGED");
    var target=jobs.actionResumeTarget(owner,job);String requestHash=hash(canonical(input));
    return work.tx.execute(tx->{lock(owner);var program=readProgram(owner,job,input.programId().toString());
      var prior=work.jdbc.queryForList("SELECT * FROM automation_action_approval_renewal WHERE id=?",input.id().toString());
      if(!prior.isEmpty()){
        var row=prior.getFirst();require(requestHash.equals(row.get("request_hash"))&&job.equals(row.get("job_id"))&&
            ((Number)row.get("member_id")).longValue()==owner,409,"WEB_ACTION_RENEW_CONFLICT");
        return webState(owner,job);
      }
      require(Set.of("active","needs_review").contains(program.state)&&program.expires.equals(input.expectedExpiresAt())&&
          program.scopeHash.equals(input.materialScopeHash()),409,"WEB_ACTION_RENEW_CHANGED");
      require(program.targetHash.equals(FormWorkspaceService.hash(target)),409,"INPUT_TARGET_CHANGED");
      var preview=previews.resolve(owner,program.selection,target);
      require(program.previewHash.equals(preview.get("previewHash")),409,"MATERIAL_PREVIEW_CHANGED");
      Instant expires=jobs.renewActionApproval(owner,job,program.device,target);
      work.jdbc.update("INSERT INTO automation_action_approval_renewal(id,program_id,job_id,member_id,device_id,request_hash,previous_expires_at,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
          input.id().toString(),program.id,job,owner,program.device,requestHash,Timestamp.from(program.expires),Timestamp.from(expires),Timestamp.from(now()));
      work.jdbc.update("UPDATE automation_action_program SET expires_at=? WHERE id=?",Timestamp.from(expires),program.id);
      return webState(owner,job);
    });
  }
  public Map<String,Object> get(String device,String credential,String job,WebActionProgramInput.Device input) {
    var context=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    // 관찰·추론 전에 실패해도 실제 승인 파일 수를 보존한다. 원문·파일 내용은 반환하지 않는다.
    var catalog=catalogs.read(context.owner(),device,job);
    return work.tx.execute(tx->{lock(context.owner());var row=program(context.owner(),job,input.programId()==null?null:input.programId().toString());current(row,context);
      // 현재 연결에서 진행 중인 행동은 허용하되 새 연결은 미확정 행동을 재실행할 수 없다.
      var result=view(row);result.put("approvedMaterials",inventoryOrder(row,catalog.inventory()));return result;});
  }
  /** 과거 ACK는 증거일 뿐이다. 새 승인의 현재 권한으로만 저장 본문 복구를 검토한다. */
  public Map<String,Object> recoveryEvidence(String device,String credential,String job,WebActionProgramInput.RecoveryEvidence input) {
    var context=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    return work.tx.execute(tx->{lock(context.owner());var program=program(context.owner(),job,input.programId().toString());
      var checked=validateRecovery(program,context,current(program,context),input.recovery(),input.siteSessionId());
      return Map.of("accepted",true,"recoverySha256",hash(canonical(input.recovery())),"entries",checked.get("entries"),"inputAuthorized","mrs-prepared-draft-recovery.v1".equals(input.recovery().version()),"submissionAuthorized",false);});
  }
  @SuppressWarnings("unchecked")
  private Map<String,Object> validateRecovery(Program program,InputJobService.ActionProgramContext context,Map<String,Object> preview,WebActionProgramInput.Recovery input,UUID session) {
    require(program.recoverySourceJob!=null&&program.recoverySourceJob.equals(input.priorJobId().toString())&&input.previousBaselineSha256().equals(input.currentBaselineSha256()),422,"WEB_ACTION_RECOVERY_SCOPE_CHANGED");
    var prior=readProgram(context.owner(),input.priorJobId().toString(),input.priorProgramId().toString());
    boolean mrs="mrs-prepared-draft-recovery.v1".equals(input.version());
    require(input.fields().size()<=(mrs?120:30),422,"WEB_ACTION_REQUEST_INVALID");
    require(!prior.job.equals(program.job)&&prior.device.equals(program.device)&&prior.targetHash.equals(program.targetHash)&&prior.origin.equals(program.origin)
        &&prior.selection.postingId().equals(program.selection.postingId())&&prior.selection.positionId().equals(program.selection.positionId())
        &&(mrs?"2".equals(WebActionMrsProtocol.pageScope(program.origin,(String)context.target().get("applicationUrl"),input.pageUrl()).step()):
            "fairy-prepared-draft-recovery.v1".equals(input.version())&&"https://kimm.fairy.im".equals(program.origin)&&input.pageUrl()==null),422,"WEB_ACTION_RECOVERY_SCOPE_CHANGED");
    var oldState=work.jdbc.queryForObject("SELECT state FROM automation_input_job WHERE id=?",String.class,prior.job);
    require(Set.of("needs_review","expired","cancelled","input_verified").contains(oldState),409,"WEB_ACTION_RECOVERY_PRIOR_BUSY");
    // 원본 revision이 바뀌면 값이 우연히 같더라도 이전 ACK로 대체하지 않는다.
    var oldPreview=previews.resolve(prior.owner,prior.selection,context.target());
    require(prior.previewHash.equals(oldPreview.get("previewHash")),409,"MATERIAL_PREVIEW_CHANGED");
    var leases=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? ORDER BY sequence_no",prior.id);
    if(mrs){
      require(leases.stream().noneMatch(lease->session.toString().equals(lease.get("site_session_id"))),422,"WEB_ACTION_RECOVERY_SESSION_CHANGED");
      var earlierRecoveries=work.jdbc.queryForList("SELECT l.request_grants_json FROM automation_action_lease l JOIN automation_action_program p ON p.id=l.program_id WHERE p.recovery_source_job_id=? AND p.member_id=?",prior.job,program.owner);
      require(earlierRecoveries.stream().noneMatch(lease->((List<Map<String,Object>>)grantMetadata(lease).getOrDefault("requests",List.of())).stream().anyMatch(grant->"draft_save".equals(grant.get("effect")))),409,"WEB_ACTION_RECOVERY_ALREADY_SAVED");
      leases=WebActionProgramRecovery.mrsLeases(program.origin,leases,work.jdbc.queryForList("SELECT proof_json FROM automation_action_resume WHERE program_id=?",prior.id),input);
    }
    var materialLeases=new HashMap<String,Map<String,Object>>();
    for(var lease:leases){
      var grants=(List<Map<String,Object>>)grantMetadata(lease).getOrDefault("requests",List.of());
      require(grants.stream().noneMatch(g->"draft_save".equals(g.get("effect"))),409,"WEB_ACTION_RECOVERY_ALREADY_SAVED");
      if("prepared".equals(lease.get("state"))&&lease.get("plan_hash")==null&&lease.get("result_hash")==null&&grants.isEmpty())continue;
      require(("verified".equals(lease.get("state"))||mrs&&"needs_review".equals(lease.get("state"))&&"upload".equals(lease.get("action_name")))&&lease.get("result_hash") instanceof String,409,"WEB_ACTION_PRIOR_ACTION_UNCONFIRMED");
      if(lease.get("material_ref")!=null)require(materialLeases.put((String)lease.get("operation_id"),lease)==null,422,"WEB_ACTION_RECOVERY_ACK_CHANGED");
    }
    require(materialLeases.size()==input.fields().size(),422,"WEB_ACTION_RECOVERY_INCOMPLETE");
    // 같은 승인 자료가 여러 칸에 쓰일 수 있다. 중복은 칸별 작업 번호로만 막고 자료 일치는 아래 영수증 대조가 확인한다.
    var seen=new HashSet<String>();var entries=new ArrayList<Map<String,Object>>();
    for(var field:input.fields()){
      require(seen.add(field.operationId()),422,"WEB_ACTION_RECOVERY_DUPLICATE");var lease=materialLeases.get(field.operationId());
      require(lease!=null&&field.receiptSha256().equals(lease.get("result_hash"))&&field.materialRef().equals(lease.get("material_ref"))
          &&field.sourceSha256().equals(lease.get("material_hash"))&&bindings(lease).size()==1,422,"WEB_ACTION_RECOVERY_ACK_CHANGED");
      var material=chosen(preview,field.materialRef());require(sourceHash(material).equals(field.sourceSha256()),422,"WEB_ACTION_RECOVERY_MATERIAL_CHANGED");
      boolean file="upload".equals(lease.get("action_name"));
      require(file?"file".equals(material.get("kind")):"profile".equals(material.get("kind"))&&Set.of("fill","select","check").contains(lease.get("action_name")),422,"WEB_ACTION_RECOVERY_KIND_CHANGED");
      if(mrs)WebActionProgramRecovery.mrsField(program.owner,prior.job,lease,field,file);
      else require(field.receipt()==null&&field.uploadEvidence()==null,422,"WEB_ACTION_RECOVERY_SCOPE_CHANGED");
      if(file&&!mrs){
        var grants=(List<Map<String,Object>>)grantMetadata(lease).getOrDefault("requests",List.of());
        var metadata=grants.stream().filter(g->WebActionFairyProtocol.stage(g,"upload_metadata")&&g.get("protocolResponse") instanceof Map<?,?>).toList();
        var bytes=grants.stream().filter(g->WebActionFairyProtocol.stage(g,"upload_bytes")).toList();
        require(grants.size()==2&&metadata.size()==1&&bytes.size()==1,422,"WEB_ACTION_RECOVERY_UPLOAD_UNCONFIRMED");
        var response=(Map<?,?>)metadata.getFirst().get("protocolResponse");var transfer=bytes.getFirst();var transferProof=(Map<?,?>)transfer.get("protocol");
        var originalFile=(Map<?,?>)material.get("file");
        require(field.fileReferenceSha256()!=null&&field.fileReferenceSha256().equals(response.get("fileReferenceSha256"))
            &&field.fieldBindingSha256().equals(response.get("fieldBindingSha256"))&&field.sourceSha256().equals(response.get("sourceSha256"))
            &&field.sourceSha256().equals(transfer.get("bodySha256"))&&"PUT".equals(transfer.get("method"))
            &&((Number)originalFile.get("sizeBytes")).longValue()==((Number)transfer.get("sizeBytes")).longValue()
            &&Objects.equals(response.get("issuedUrlSha256"),transfer.get("urlSha256"))
            &&Objects.equals(response.get("responseSha256"),transferProof.get("priorResponseSha256"))
            &&Objects.equals(response.get("fileReferenceSha256"),transferProof.get("fileReferenceSha256")),422,"WEB_ACTION_RECOVERY_UPLOAD_CHANGED");
      }else if(!file)require(field.fileReferenceSha256()==null,422,"WEB_ACTION_RECOVERY_KIND_CHANGED");
      entries.add(Map.of("operationId",field.operationId(),"materialRef",field.materialRef(),"sourceSha256",field.sourceSha256(),"kind",file?"file":"field"));
    }
    var result=new LinkedHashMap<String,Object>(json.convertValue(input,Map.class));result.put("recoverySha256",hash(canonical(input)));result.put("entries",entries);return result;
  }
  @SuppressWarnings("unchecked")
  private List<Map<String,Object>> inventoryOrder(Program program,List<Map<String,Object>> inventory) {
    if(program.sourcePolicy==null)return inventory;var order=(List<String>)program.sourcePolicy.get("sourceRecordOrder");
    return inventory.stream().map(item->{var value=new LinkedHashMap<>(item);int index=order.indexOf(item.get("sourceRecordRef"));if(index>=0)value.put("sourceDisplayOrder",index);return (Map<String,Object>)value;}).toList();
  }
  @SuppressWarnings("unchecked")
  private Map<String,Object> sourceAllocation(Map<String,Object> lease) {
    Object value=grantMetadata(lease).get("sourceAllocation");return value instanceof Map<?,?>?(Map<String,Object>)value:null;
  }
  @SuppressWarnings("unchecked")
  public Map<String,Object> allocateSource(String device,String credential,String job,WebActionSourceInput.Allocate input) {
    var context=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    var observation=bound(device,job,input.sequence(),input.siteSessionId(),input.observationHash(),input.pageRevision(),input.action());
    require(Set.of("fill","select","check").contains(input.action().action())&&input.sourceScopeKey().equals(input.sourceGroupObservation().sourceScopeKey()),422,"WEB_ACTION_SOURCE_GROUP_INVALID");
    var fields=WebActionSourceAllocator.fields(input.sourceGroupObservation(),observation);var program=program(context.owner(),job,input.programId().toString());
    var otherOccupiedFields=WebActionSourceAllocator.otherOccupiedFields(input.sourceGroupObservation(),observation);
    require(program.sourcePolicy!=null,409,"WEB_ACTION_SOURCE_POLICY_NOT_APPROVED");var preview=current(program,context);
    String groupHash=hash(canonical(input.sourceGroupObservation()));
    var prior=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND sequence_no=?",program.id,input.sequence());
    if(!prior.isEmpty()){
      validateLease(prior.getFirst(),input.siteSessionId(),input.observationHash(),input.pageRevision(),input.action().element_ref());
      var saved=sourceAllocation(prior.getFirst());require(saved!=null&&groupHash.equals(saved.get("groupObservationSha256")),409,"WEB_ACTION_SOURCE_ALLOCATION_CHANGED");return saved;
    }
    require(input.sourceGroupObservation().otherOccupiedGroups()!=null,422,"WEB_ACTION_SOURCE_GROUP_OBSERVATION_REQUIRED");
    var rows=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",program.id);
    Set<String> excluded=new HashSet<>(),same=new HashSet<>();
    for(var row:rows){var metadata=grantMetadata(row);Object ref=metadata.get("sourceRecordRef");if(ref instanceof String record){
      if(input.sourceScopeKey().equals(metadata.get("sourceScopeKey")))same.add(record);else excluded.add(record);}}
    require(same.size()<=1,409,"WEB_ACTION_SOURCE_ALLOCATION_CHANGED");
    var approved=(List<Map<String,Object>>)preview.get("materials");
    if(!same.isEmpty())for(var material:approved){String ref=WebActionSourceGroups.recordRef(material);if(ref!=null&&!same.contains(ref))excluded.add(ref);}
    // 같은 승인에서 이 묶음에 이미 배정한 이력은 다음 칸에서도 그대로 쓴다. 칸마다 모델에 다시 물으면
    // 같은 카드의 판정이 흔들려 일부 칸만 채운 채 멈춘다. 승인 자료에 그 이력이 남아 있을 때만 재사용한다.
    WebActionSourceAllocator.Choice reused=null;
    if(same.size()==1){String record=same.iterator().next();
      for(var row:rows){var metadata=grantMetadata(row);
        if(input.sourceScopeKey().equals(metadata.get("sourceScopeKey"))&&record.equals(metadata.get("sourceRecordRef"))&&metadata.get("sourceAllocation") instanceof Map<?,?> earlier
            &&earlier.get("sourceGroupAlias") instanceof String alias&&earlier.get("eligibleSourceRecordRefs") instanceof List<?> eligible
            &&earlier.get("selectionMode") instanceof String mode&&earlier.get("constraintStatus") instanceof String constraint
            &&approved.stream().anyMatch(m->record.equals(WebActionSourceGroups.recordRef(m)))){
          reused=new WebActionSourceAllocator.Choice(record,alias,eligible.stream().map(String::valueOf).toList(),mode,constraint,null);break;}}}
    var choice=reused!=null?reused:sourceAllocator.choose(context.owner(),input.sourceGroupObservation(),fields,approved,excluded,program.sourcePolicy,
        value->jobs.actionModelTrace(context.owner(),device,job,input.sequence(),"source_record",value.modelRef(),value.errorCode()),otherOccupiedFields);
    if(choice==null){require(approved.stream().noneMatch(m->"profile".equals(m.get("kind"))),422,"WEB_ACTION_SOURCE_RECORD_UNCERTAIN");
      var notApplicable=allocationContext(program,input,groupHash);notApplicable.put("status","not_applicable");notApplicable.put("reason","no_profile_candidates");return notApplicable;}
    var freshContext=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    return work.tx.execute(tx->{lock(context.owner());var freshProgram=program(context.owner(),job,input.programId().toString());current(freshProgram,freshContext);
      require(suggestions.bound(device,job,input.sequence(),input.siteSessionId(),input.observationHash()).equals(observation),409,"WEB_ACTION_OBSERVATION_CHANGED");
      var freshRows=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",program.id);
      var existing=freshRows.stream().filter(r->((Number)r.get("sequence_no")).longValue()==input.sequence()).toList();
      if(!existing.isEmpty()){var saved=sourceAllocation(existing.getFirst());require(saved!=null&&groupHash.equals(saved.get("groupObservationSha256")),409,"WEB_ACTION_SOURCE_ALLOCATION_CHANGED");return saved;}
      for(var row:freshRows){var metadata=grantMetadata(row);if(choice.record().equals(metadata.get("sourceRecordRef")))require(input.sourceScopeKey().equals(metadata.get("sourceScopeKey")),409,"WEB_ACTION_SOURCE_RECORD_ALREADY_ALLOCATED");}
      require(freshRows.size()<program.maxSteps,409,"WEB_ACTION_STEP_LIMIT");
      String id=UUID.randomUUID().toString();Instant expiry=now().plusSeconds(300);if(expiry.isAfter(program.expires))expiry=program.expires;
      var result=allocationContext(program,input,groupHash);result.put("status","allocated");result.put("allocationId",id);result.put("sourceRecordRef",choice.record());result.put("sourceGroupAlias",choice.alias());
      result.put("eligibleSourceRecordRefs",choice.eligible());result.put("selectionMode",choice.mode());result.put("constraintStatus",choice.constraintStatus());result.put("expiresAt",expiry.toString());
      var metadata=Map.of("requests",List.of(),"sourceScopeKey",input.sourceScopeKey(),"sourceRecordRef",choice.record(),"sourceAllocationId",id,"sourceAllocation",result);
      work.jdbc.update("INSERT INTO automation_action_lease(id,program_id,sequence_no,operation_id,site_session_id,observation_hash,page_revision,action_name,element_ref,request_grants_json,state,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,'prepared',?,?)",
          id,program.id,input.sequence(),hash(program.id+":"+input.sequence()),input.siteSessionId().toString(),input.observationHash(),input.pageRevision(),operation(input.action(),target(observation)),input.action().element_ref(),FormObservationValidator.canonical(metadata),Timestamp.from(now()),Timestamp.from(expiry));return result;
    });
  }
  private Map<String,Object> allocationContext(Program program,WebActionSourceInput.Allocate input,String groupHash){
    var result=new LinkedHashMap<String,Object>();result.put("contractVersion","source-record-allocation.v1");result.put("programId",program.id);
    result.put("groupObservationSha256",groupHash);result.put("materialScopeHash",program.scopeHash);result.put("siteSessionId",input.siteSessionId().toString());
    result.put("sourceScopeKey",input.sourceScopeKey());result.put("sequence",input.sequence());result.put("inputAuthorized",false);result.put("submissionAuthorized",false);return result;
  }
  private WebActionSuggestionService.BoundObservation bound(String device,String job,long sequence,UUID session,String observationHash,String revision,WebActionInput.Proposal action) {
    jobs.actionResumeSequence(job,sequence,session);
    var bound=suggestions.bound(device,job,sequence,session,observationHash);
    require(bound.revision().equals(revision)&&bound.suggestion().equals(action),409,"WEB_ACTION_OBSERVATION_CHANGED");return bound;
  }
  private WebActionInput.Element target(WebActionSuggestionService.BoundObservation bound) {
    return bound.elements().stream().filter(e->e.ref().equals(bound.suggestion().element_ref())).findFirst().orElseThrow(()->new FormWorkspaceService.Failure(422,"WEB_ACTION_TARGET_MISSING"));
  }
  private String operation(WebActionInput.Proposal action,WebActionInput.Element element) {
    String kind=Objects.toString(element.type(),"");
    boolean checkControl=Set.of("checkbox","radio").contains(kind)||Set.of("checkbox","radio").contains(element.role());
    String op="click".equals(action.action())&&checkControl?"check":action.action();
    require(ACTIONS.contains(op)&&!Set.of("done","needs_user_input").contains(op),422,"WEB_ACTION_NOT_EXECUTABLE");
    // 긴 글 칸(자소서 문항)은 문항 글에 '제출'·'동의'·'삭제' 같은 낱말이 들어갈 수 있다. 누르거나 체크하는 동작이 아니므로 계정·인증에 관한 낱말만 막는다
    // (2026-11-16 그리팅 그린케미칼: 문항 글의 낱말 때문에 승인한 답을 넣지 못하고 작업이 끝남).
    boolean longText="fill".equals(op)&&("textarea".equals(element.tag())||"textbox".equals(element.role())&&"div".equals(element.tag()));
    require(!(longText?CREDENTIAL_RISK:RISK).matcher(element.name()+" "+Objects.toString(element.context(),"")).find(),422,"WEB_ACTION_REQUIRES_USER");
    require(!Boolean.TRUE.equals(element.disabled()),422,"WEB_ACTION_CONTROL_DISABLED");
    require(!Set.of("password","hidden","reset").contains(kind),422,"WEB_ACTION_CONTROL_INVALID");
    require(switch(op){case "fill" -> !Boolean.TRUE.equals(element.readonly())&&(Set.of("input","textarea").contains(element.tag())||"textbox".equals(element.role()))&&!Set.of("file","checkbox","radio").contains(kind);
      case "upload" -> kind.equals("file");case "select" -> element.tag().equals("select")||"combobox".equals(element.role());case "check" -> checkControl;default -> true;},422,"WEB_ACTION_CONTROL_INVALID");return op;
  }
  @SuppressWarnings("unchecked")
  private Map<String,Object> chosen(Map<String,Object> preview,String ref) {
    return ((List<Map<String,Object>>)preview.get("materials")).stream().filter(m->ref.equals(m.get("materialRef"))).findFirst()
        .orElseThrow(()->new FormWorkspaceService.Failure(403,"INPUT_MATERIAL_NOT_SELECTED"));
  }
  private static String sourceHash(Map<String,Object> material) {return (String)("file".equals(material.get("kind"))?((Map<?,?>)material.get("file")).get("sha256"):material.get("sha256"));}
  private static List<Map<String,Object>> bindings(List<Map<String,Object>> materials) {
    return materials.stream().map(m->Map.<String,Object>of("materialRef",m.get("materialRef"),"sourceSha256",sourceHash(m))).toList();
  }
  @SuppressWarnings("unchecked")
  private static List<Map<String,Object>> bindings(Map<String,Object> lease) {
    if(lease.get("material_set_json")!=null)return (List<Map<String,Object>>)FormObservationValidator.read((String)lease.get("material_set_json")).get("files");
    return lease.get("material_ref")==null?List.of():List.of(Map.of("materialRef",lease.get("material_ref"),"sourceSha256",lease.get("material_hash")));
  }
  private void validateFiles(WebActionInput.Element element,List<Map<String,Object>> materials) {
    require(!materials.isEmpty()&&materials.size()<=8&&(Boolean.TRUE.equals(element.multiple())||materials.size()==1),422,"WEB_ACTION_FILE_SET_INVALID");
    var hashes=new HashSet<String>();var names=new HashSet<String>();long total=0;
    for(var material:materials) {
      require("file".equals(material.get("kind")),422,"WEB_ACTION_MATERIAL_KIND_MISMATCH");var file=(Map<?,?>)material.get("file");
      String name=((String)file.get("name")).toLowerCase(Locale.ROOT),mime=((String)file.get("mimeType")).toLowerCase(Locale.ROOT);long size=((Number)file.get("sizeBytes")).longValue();
      require(hashes.add(sourceHash(material))&&names.add(name)&&size>0&&size<=10L*1024*1024,422,"WEB_ACTION_FILE_SET_INVALID");total+=size;
      require(element.accept()==null||element.accept().isEmpty()||element.accept().stream().map(v->v.toLowerCase(Locale.ROOT).strip()).anyMatch(v->v.startsWith(".")?name.endsWith(v):v.endsWith("/*")?mime.startsWith(v.substring(0,v.length()-1)):mime.equals(v)),422,"WEB_ACTION_FILE_TYPE_MISMATCH");
    }
    require(total<=80L*1024*1024,422,"WEB_ACTION_FILE_SET_TOO_LARGE");
  }
  private boolean readOnlyMatch(Map<String,Object> lease) {
    Object value=lease.get("read_only_match");return Boolean.TRUE.equals(value)||value instanceof Number number&&number.intValue()==1;
  }
  private Map<String,Object> materialView(Program program,Map<String,Object> material) {
    var result=new LinkedHashMap<>(material);result.put("approved",true);result.put("ownerId",String.valueOf(program.owner));result.put("jobId",program.job);
    WebActionSourceGroups.describe(material,result);
    result.put("revision",Objects.toString(material.get("revision")));result.put("sha256",sourceHash(material));
    if("profile".equals(material.get("kind"))&&Set.of("true","false").contains(Objects.toString(material.get("text"))))result.put("boolean",Boolean.parseBoolean((String)material.get("text")));
    return result;
  }
  @SuppressWarnings("unchecked")
  public Map<String,Object> resolve(String device,String credential,String job,WebActionProgramInput.Bound input) {
    var context=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    var observation=bound(device,job,input.sequence(),input.siteSessionId(),input.observationHash(),input.pageRevision(),input.action());
    var element=target(observation);String operation=operation(input.action(),element);
    require(!operation.equals("click")||"option".equals(element.role()),422,"WEB_ACTION_NO_MATERIAL_REQUIRED");
    var program=program(context.owner(),job,input.programId().toString());var preview=current(program,context);
    var prior=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND sequence_no=?",program.id,input.sequence());
    if(!prior.isEmpty())validateLease(prior.getFirst(),input.siteSessionId(),input.observationHash(),input.pageRevision(),input.action().element_ref());
    String sourceRecord=allocatedRecord(program,prior,input.sourceAllocationId(),input.sourceScopeKey(),
        sourceBinding(program,preview,input.sequence(),input.siteSessionId(),input.sourceScopeKey(),input.sourceBinding()));
    boolean multiple=operation.equals("upload")&&Boolean.TRUE.equals(element.multiple());
    // 이력 배정이 없는 칸: 공식 필드가 같은 승인 이력 중 아직 쓰지 않은 이력이 하나뿐이면 그 이력의 값을 쓴다.
    // 배정 없이 모델에 맡기면 이미 넣은 이력을 다음 행에 다시 고른다(2026-11-14 윈스 3단계: 자격증 두 행에 같은 자격증).
    String resolveRecord=sourceRecord!=null?sourceRecord:unusedHintedRecord(program,(List<Map<String,Object>>)preview.get("materials"),input.sourceFieldHint(),operation);
    // 사이트 규약이 없는 양식: 묶음 이름과 칸 이름이 공식 구분·필드 하나를 가리키고 그 구분의 승인 이력이 여럿이면, 그 필드에 아직 쓰지 않은
    // 이력 가운데 승인 순서의 첫 이력을 쓴다. 모델에 맡기면 이력이 둘일 때 답을 못 받아 저장한 값이 있는데도 물었다
    // (2026-11-15 그리팅 다우데이타: 자격이 두 건인데 자격증명·발급기관을 물음).
    if(resolveRecord==null&&input.sourceFieldHint()==null&&!operation.equals("upload"))
      resolveRecord=firstUnusedCaptionRecord(program,(List<Map<String,Object>>)preview.get("materials"),element);
    // '병역구분'은 병역 여부(군필·미필)를 묻는 양식도 있고 복무 형태(현역병·상근예비역 등)를 묻는 양식도 있다. 병역 여부를 이 작업에서 이미 다른 칸에
    // 넣었으면 이 칸은 복무 형태로 본다(2026-11-15 그리팅 다우데이타·캐시워크: '군필' 칸 옆의 '병역구분 *'을 저장 값이 없어 물음).
    var fieldHint=input.sourceFieldHint();
    if(fieldHint==null&&resolveRecord==null&&WebActionMaterialResolver.militaryTypeCaption(element)) {
      var serviceType=((List<Map<String,Object>>)preview.get("materials")).stream().filter(m->"militaryServiceType".equals(m.get("fieldKey"))
          &&Objects.toString(m.get("label"),"").startsWith("기본정보 · ")&&WebActionSourceGroups.recordRef(m)!=null).findFirst().orElse(null);
      boolean statusUsed=work.jdbc.queryForList("SELECT material_ref FROM automation_action_lease WHERE program_id=? AND state='verified' AND material_ref IS NOT NULL",String.class,program.id)
          .stream().anyMatch(ref->ref.endsWith(":militaryStatus"));
      if(serviceType!=null&&statusUsed){resolveRecord=WebActionSourceGroups.recordRef(serviceType);fieldHint=new WebActionSourceInput.FieldHint(null,"기본정보","militaryServiceType");}
    }
    // 같은 화면에 성 칸이 따로 있으면 이름 칸은 성을 뺀 이름이다. PC는 채워서 확인이 끝난 칸을 다음 관찰에서 빼므로,
    // 지금 관찰만 보면 성 칸을 먼저 채운 뒤에는 성 칸이 없는 화면으로 보여 이름 칸에 성명 전체가 들어갔다(2026-11-17 토스: 성 '김', 이름 '김시연').
    // 이 작업에서 이미 성(영문 성) 자료를 넣은 기록이 있으면 성 칸이 있는 화면으로 본다.
    var pageNameParts=new HashSet<String>(observation.elements().stream().map(WebActionMaterialResolver::pageNamePart).filter(Objects::nonNull).toList());
    for(String ref:work.jdbc.queryForList("SELECT material_ref FROM automation_action_lease WHERE program_id=? AND material_ref IS NOT NULL",String.class,program.id)) {
      if(ref.endsWith(":lastName"))pageNameParts.add(WebActionMaterialResolver.SURNAME);
      if(ref.endsWith(":englishLastName"))pageNameParts.add(WebActionMaterialResolver.ENGLISH_SURNAME);
    }
    List<Map<String,Object>> selected;
    java.util.function.Consumer<WebActionMaterialResolver.ModelObservation> modelTrace=value->jobs.actionModelTrace(context.owner(),device,job,input.sequence(),
        operation.equals("upload")?"file_material":"text_material",value.modelRef(),value.errorCode());
    if(prior.isEmpty()||prior.getFirst().get("material_ref")==null&&input.sourceAllocationId()!=null)selected=multiple?resolver.selectFiles(element,(List<Map<String,Object>>)preview.get("materials"),modelTrace):List.of(resolver.select(element,(List<Map<String,Object>>)preview.get("materials"),resolveRecord,fieldHint,pageNameParts,modelTrace));
    else {var lease=prior.getFirst();validateLease(lease,input.siteSessionId(),input.observationHash(),input.pageRevision(),input.action().element_ref());
      require(lease.get("material_ref") instanceof String,409,"WEB_ACTION_MATERIAL_CHANGED");
      selected=bindings(lease).stream().map(ref->{var material=chosen(preview,(String)ref.get("materialRef"));require(sourceHash(material).equals(ref.get("sourceSha256")),409,"MATERIAL_PREVIEW_CHANGED");return material;}).toList();}
    require(sourceRecord==null||selected.stream().allMatch(value->!"profile".equals(value.get("kind"))||sourceRecord.equals(WebActionSourceGroups.recordRef(value))),409,"WEB_ACTION_SOURCE_BINDING_CHANGED");
    require(input.sourceAllocationId()==null||selected.stream().allMatch(value->"profile".equals(value.get("kind"))),422,"WEB_ACTION_SOURCE_RECORD_UNCERTAIN");
    var selectedBindings=bindings(selected);String selectedRef=(String)selected.getFirst().get("materialRef"),selectedHash=sourceHash(selected.getFirst());
    var freshContext=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    return work.tx.execute(tx->{lock(context.owner());var freshProgram=program(context.owner(),job,input.programId().toString());
      var fresh=current(freshProgram,freshContext);var materials=selectedBindings.stream().map(ref->{var material=chosen(fresh,(String)ref.get("materialRef"));require(ref.get("sourceSha256").equals(sourceHash(material)),409,"MATERIAL_PREVIEW_CHANGED");return material;}).toList();var material=materials.getFirst();
      require(suggestions.bound(device,job,input.sequence(),input.siteSessionId(),input.observationHash()).equals(observation),409,"WEB_ACTION_OBSERVATION_CHANGED");
      var currentLeases=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND sequence_no=?",program.id,input.sequence());
      require(Objects.equals(sourceRecord,allocatedRecord(freshProgram,currentLeases,input.sourceAllocationId(),input.sourceScopeKey(),sourceBinding(freshProgram,fresh,input.sequence(),input.siteSessionId(),input.sourceScopeKey(),input.sourceBinding()))),409,"WEB_ACTION_SOURCE_BINDING_CHANGED");
      for(var value:materials)validateOriginal(element,operation,value,true);
      if(operation.equals("upload"))validateFiles(element,materials);
      var existing=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND sequence_no=?",program.id,input.sequence());
      if(existing.isEmpty()) {
        require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,program.id)<program.maxSteps,409,"WEB_ACTION_STEP_LIMIT");
        work.jdbc.update("INSERT INTO automation_action_lease(id,program_id,sequence_no,operation_id,site_session_id,observation_hash,page_revision,action_name,element_ref,material_ref,material_hash,material_set_json,state,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'prepared',?,?)",
            UUID.randomUUID().toString(),program.id,input.sequence(),hash(program.id+":"+input.sequence()),input.siteSessionId().toString(),input.observationHash(),input.pageRevision(),operation,input.action().element_ref(),selectedRef,selectedHash,multiple?FormObservationValidator.canonical(Map.of("files",selectedBindings)):null,Timestamp.from(now()),Timestamp.from(now().plusSeconds(60)));
      } else {validateLease(existing.getFirst(),input.siteSessionId(),input.observationHash(),input.pageRevision(),input.action().element_ref());
        if(existing.getFirst().get("material_ref")==null&&input.sourceAllocationId()!=null)
          require(work.jdbc.update("UPDATE automation_action_lease SET material_ref=?,material_hash=? WHERE id=? AND state='prepared' AND material_ref IS NULL",selectedRef,selectedHash,input.sourceAllocationId().toString())==1,409,"WEB_ACTION_MATERIAL_CHANGED");
        else require(selectedBindings.equals(bindings(existing.getFirst())),409,"WEB_ACTION_MATERIAL_CHANGED");}
      var result=materialView(freshProgram,material);if(multiple)result.put("files",materials.stream().map(value->materialView(freshProgram,value)).toList());return result;
    });
  }
  private Map<String,Object> grantMetadata(Map<String,Object> lease) {
    return lease.get("request_grants_json")==null?new LinkedHashMap<>():new LinkedHashMap<>(FormObservationValidator.read((String)lease.get("request_grants_json")));
  }
  /** 공식 필드를 가진 승인 이력 중 이 필드에 아직 쓰지 않은 이력이 하나뿐일 때 그 이력. 그 밖에는 null(모델이 가른다).
   *  이력이 하나뿐인 구분도 포함한다(2026-11-14 윈스 어학 시험명: 배정 없이 모델에 맡겨 확인 필요로 남았다). */
  private String unusedHintedRecord(Program program,List<Map<String,Object>> materials,WebActionSourceInput.FieldHint hint,String operation) {
    if(hint==null||"upload".equals(operation))return null;
    var candidates=new LinkedHashSet<String>();
    for(var material:materials) {
      String record=WebActionSourceGroups.recordRef(material);
      if(record!=null&&hint.fieldKey().equals(material.get("fieldKey"))&&Objects.toString(material.get("label"),"").startsWith(hint.section()+" · "))candidates.add(record);
    }
    if(candidates.isEmpty())return null;
    var used=new HashSet<String>();
    for(String ref:work.jdbc.queryForList("SELECT material_ref FROM automation_action_lease WHERE program_id=? AND state='verified' AND material_ref IS NOT NULL",String.class,program.id)) {
      var parts=ref.split(":");// 같은 필드에 쓰인 이력만 센다. 한 행의 다른 칸(이름 뒤 취득일)은 같은 이력을 이어 써야 한다.
      if(parts.length==3&&"profile".equals(parts[0])&&hint.fieldKey().equals(parts[2]))used.add(parts[0]+":"+parts[1]);
    }
    var unused=candidates.stream().filter(record->!used.contains(record)).toList();
    return unused.size()==1?unused.getFirst():null;
  }
  /** 칸 이름이 가리키는 공식 필드를 가진 승인 이력이 둘 이상일 때, 그 필드에 아직 쓰지 않은 첫 이력. 정할 수 없으면 null.
   *  모든 이력을 이미 썼으면 선택 칸은 자료 없음으로 넘긴다(이력보다 많은 빈 행에 같은 이력을 되풀이해 넣지 않는다). */
  private String firstUnusedCaptionRecord(Program program,List<Map<String,Object>> materials,WebActionInput.Element element) {
    var hint=WebActionMaterialResolver.captionHint(element);if(hint==null)return null;
    var candidates=new LinkedHashSet<String>();
    for(var material:materials) {
      String record=WebActionSourceGroups.recordRef(material);
      if(record!=null&&hint.fieldKey().equals(material.get("fieldKey"))&&Objects.toString(material.get("label"),"").startsWith(hint.section()+" · "))candidates.add(record);
    }
    if(candidates.size()<2)return null;
    var used=new HashSet<String>();
    for(String ref:work.jdbc.queryForList("SELECT material_ref FROM automation_action_lease WHERE program_id=? AND state='verified' AND material_ref IS NOT NULL",String.class,program.id)) {
      var parts=ref.split(":");
      if(parts.length==3&&"profile".equals(parts[0])&&hint.fieldKey().equals(parts[2]))used.add(parts[0]+":"+parts[1]);
    }
    var unused=candidates.stream().filter(record->!used.contains(record)).toList();
    require(!unused.isEmpty()||Boolean.TRUE.equals(element.required()),422,"WEB_ACTION_MATERIAL_MISSING");
    return unused.isEmpty()?null:unused.getFirst();
  }
  private String allocatedRecord(Program program,List<Map<String,Object>> prior,UUID id,String scope,String acknowledged) {
    var allocation=prior.isEmpty()?null:sourceAllocation(prior.getFirst());
    if(id==null){require(allocation==null,409,"WEB_ACTION_SOURCE_ALLOCATION_REQUIRED");return acknowledged;}
    require(allocation!=null&&id.toString().equals(prior.getFirst().get("id"))&&scope!=null&&scope.equals(allocation.get("sourceScopeKey"))
        &&program.scopeHash.equals(allocation.get("materialScopeHash"))&&now().isBefore(Instant.parse((String)allocation.get("expiresAt"))),409,"WEB_ACTION_SOURCE_ALLOCATION_CHANGED");
    String record=(String)allocation.get("sourceRecordRef");require(acknowledged==null||record.equals(acknowledged),409,"WEB_ACTION_SOURCE_BINDING_CHANGED");return record;
  }
  /** 원래 ACK된 같은 DOM 묶음의 이력만 좁힌다. scope 이름만으로 원본을 추측하지 않는다. */
  private String sourceBinding(Program program,Map<String,Object> preview,long sequence,UUID session,String scope,WebActionProgramInput.SourceBinding proof) {
    require(scope==null||scope.matches("[a-f0-9]{64}"),422,"WEB_ACTION_SOURCE_BINDING_INVALID");
    require(proof==null||scope!=null&&scope.equals(proof.sourceScopeKey()),422,"WEB_ACTION_SOURCE_BINDING_INVALID");
    if(scope==null)return null;
    var prior=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND site_session_id=? AND state='verified'",program.id,session.toString()).stream()
        .filter(row->scope.equals(grantMetadata(row).get("sourceScopeKey"))).toList();
    if(proof==null){require(prior.isEmpty(),409,"WEB_ACTION_SOURCE_BINDING_REQUIRED");return null;}
    var receipt=proof.receipt();require(receipt!=null&&receipt.get("operationId") instanceof String
        &&scope.equals(receipt.get("sourceScopeKey")),422,"WEB_ACTION_SOURCE_BINDING_INVALID");
    var matches=prior.stream().filter(row->Objects.equals(row.get("operation_id"),receipt.get("operationId"))).toList();
    require(matches.size()==1,409,"WEB_ACTION_SOURCE_BINDING_UNCONFIRMED");var original=matches.getFirst();
    require(((Number)original.get("sequence_no")).longValue()<sequence
        &&Objects.equals(original.get("result_hash"),FormWorkspaceService.hash(receipt))
        &&Objects.equals(original.get("material_ref"),receipt.get("materialRef")),409,"WEB_ACTION_SOURCE_BINDING_CHANGED");
    var material=chosen(preview,(String)original.get("material_ref"));String record=WebActionSourceGroups.recordRef(material);
    require(record!=null&&record.equals(proof.sourceRecordRef())&&Objects.equals(sourceHash(material),original.get("material_hash"))
        &&prior.stream().allMatch(row->record.equals(grantMetadata(row).get("sourceRecordRef"))),409,"WEB_ACTION_SOURCE_BINDING_CHANGED");
    return record;
  }
  private void validateLease(Map<String,Object> lease,UUID session,String observationHash,String revision,String ref) {
    require(session.toString().equals(lease.get("site_session_id"))&&observationHash.equals(lease.get("observation_hash"))
        &&revision.equals(lease.get("page_revision"))&&ref.equals(lease.get("element_ref"))
        &&Set.of("prepared","issued").contains(lease.get("state"))&&now().isBefore(PcQuestionService.instant(lease,"expires_at")),409,"WEB_ACTION_LEASE_CHANGED");
  }
  private void validateOriginal(WebActionInput.Element element,String operation,Map<String,Object> material,boolean readOnly) {
    String kind=(String)material.get("kind"),text=(String)material.get("text");
    if(operation.equals("upload")) {
      require(kind.equals("file")&&(readOnly||!Boolean.TRUE.equals(element.valuePresent())),422,"WEB_ACTION_FILE_REQUIRES_REVIEW");return;
    }
    require(!kind.equals("file")&&text!=null&&!text.isBlank(),422,"WEB_ACTION_MATERIAL_KIND_MISMATCH");
    require(element.maxLength()==null||text.length()<=element.maxLength(),422,"ANSWER_LENGTH_EXCEEDED");
    if(operation.equals("select")) {
      require(Set.of("profile","answer").contains(kind),422,"WEB_ACTION_MATERIAL_KIND_MISMATCH");
      // ARIA 검색 옵션은 펼친 뒤에 나타날 수 있다. PC가 연결된 popup의 원문 exact 1개만 선택한다.
      // 정확히 같은 선택지가 없으면 대응표로 선택지 하나가 정해질 때만 허용한다(WebActionOptionAlias).
      if(element.tag().equals("select"))require(element.options()!=null&&(element.options().stream().filter(text::equals).count()==1||
          element.options().stream().noneMatch(text::equals)&&element.options().stream().filter(option->WebActionOptionAlias.equivalent(text,option)).count()==1),422,"INPUT_OPTION_REQUIRES_REVIEW");
    }
    if(operation.equals("check"))require(kind.equals("profile")&&(Set.of("true","false").contains(text)||("radio".equals(element.type())||"radio".equals(element.role()))&&WebActionOptionAlias.equivalent(text,element.name())),422,"WEB_ACTION_BOOLEAN_UNCONFIRMED");
    if(Boolean.TRUE.equals(element.valuePresent())) {
      boolean identical=operation.equals("select")?(element.selected()!=null&&element.selected().equals(List.of(text))||"combobox".equals(element.role())&&hash(json.writeValueAsString(text)).equals(element.stateSha256())):
          operation.equals("check")?Boolean.TRUE.equals(element.checked())&&(text.equals("true")||WebActionOptionAlias.equivalent(text,element.name())):
          hash(json.writeValueAsString(text)).equals(element.stateSha256());
      require(identical,409,"WEB_ACTION_EXISTING_VALUE_CONFLICT");
    }
  }
  @SuppressWarnings("unchecked")
  public MaterialService.Download download(String device,String credential,String job,WebActionProgramInput.Bound input) {
    var resolved=resolve(device,credential,job,input);var selected=resolved.containsKey("files")?(List<Map<String,Object>>)resolved.get("files"):List.of(resolved);
    var material=selected.stream().filter(value->"file".equals(value.get("kind"))&&input.materialRef()!=null&&input.materialRef().equals(value.get("materialRef"))).findFirst().orElseThrow(()->new FormWorkspaceService.Failure(422,"INPUT_MATERIAL_KIND_MISMATCH"));
    var file=(Map<?,?>)material.get("file");var result=files.download(Long.parseLong(input.expectedOwnerId()),UUID.fromString((String)material.get("materialId")),UUID.fromString((String)file.get("id")));
    if(!result.metadata().sha256().equals(material.get("sha256"))) {result.close();throw new FormWorkspaceService.Failure(409,"MATERIAL_PREVIEW_CHANGED");}return result;
  }
  public Map<String,Object> authorize(String device,String credential,String job,WebActionProgramInput.Authorize input) {
    var context=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    jobs.actionResumeSequence(job,input.sequence(),input.siteSessionId());
    var observation=suggestions.bound(device,job,input.sequence(),input.siteSessionId(),input.observationHash());
    var element=target(observation);String operation=operation(observation.suggestion(),element);
    var plan=input.plan();boolean multiple=operation.equals("upload")&&Boolean.TRUE.equals(element.multiple());
    boolean readOnlyMatch=Boolean.TRUE.equals(plan.get("alreadyMatched"));
    var keys=new HashSet<>(Set.of("operationId","ownerId","jobId","siteSessionId","origin","pageUrl","pageRevision","action","operation","materialRef","sourceSha256"));
    if(plan.containsKey("sourceScopeKey"))keys.add("sourceScopeKey");if(plan.containsKey("sourceBinding"))keys.add("sourceBinding");
    UUID allocationId=null;if(plan.containsKey("sourceAllocationId")){keys.add("sourceAllocationId");try{allocationId=UUID.fromString((String)plan.get("sourceAllocationId"));}catch(RuntimeException error){throw new FormWorkspaceService.Failure(422,"WEB_ACTION_SOURCE_ALLOCATION_CHANGED");}}
    final var sourceAllocationId=allocationId;
    String sourceScope=plan.get("sourceScopeKey") instanceof String value?value:null;
    require(!plan.containsKey("sourceScopeKey")||sourceScope!=null&&sourceScope.matches("[a-f0-9]{64}"),422,"WEB_ACTION_SOURCE_BINDING_INVALID");
    WebActionProgramInput.SourceBinding proof=null;
    if(plan.containsKey("sourceBinding")){try{proof=json.convertValue(plan.get("sourceBinding"),WebActionProgramInput.SourceBinding.class);}catch(RuntimeException error){throw new FormWorkspaceService.Failure(422,"WEB_ACTION_SOURCE_BINDING_INVALID");}}
    final var sourceProof=proof;
    if(multiple)keys.add("fileMaterials");if(readOnlyMatch){require(operation.equals("upload"),422,"WEB_ACTION_PLAN_INVALID");keys.addAll(Set.of("alreadyMatched","existingFileHashes"));}
    require(plan.keySet().equals(keys),422,"WEB_ACTION_PLAN_INVALID");
    require(plan.get("operationId") instanceof String op&&op.matches("[a-f0-9]{64}")&&input.expectedOwnerId().equals(plan.get("ownerId"))&&job.equals(plan.get("jobId"))
        &&input.siteSessionId().toString().equals(plan.get("siteSessionId"))&&context.origin().equals(plan.get("origin"))
        &&plan.get("pageUrl") instanceof String url&&context.origin().equals(WebActionInput.pageOrigin(url))&&observation.revision().equals(plan.get("pageRevision"))
        &&operation.equals(plan.get("operation"))&&json.convertValue(observation.suggestion(),Map.class).equals(plan.get("action")),422,"WEB_ACTION_PLAN_INVALID");
    String planHash=hash(FormObservationValidator.canonical(plan));require(planHash.equals(input.requestSha256()),422,"WEB_ACTION_PLAN_HASH_MISMATCH");
    return work.tx.execute(tx->{lock(context.owner());var program=program(context.owner(),job,input.programId().toString());var preview=current(program,context);
      require(program.recoverySourceJob==null||!WebActionMrsProtocol.recoveryOrigin(program.origin,(String)context.target().get("applicationUrl"))
          ||!operation.equals("click")||!"다음".equals(element.name().trim()),409,"WEB_ACTION_RECOVERY_USE_DRAFT_SAVE");
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=? AND state IN ('issued','needs_review')",Integer.class,program.id)==0,409,"WEB_ACTION_PRIOR_ACTION_UNCONFIRMED");
      var prior=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND sequence_no=?",program.id,input.sequence());
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=? AND operation_id=? AND sequence_no<>?",Integer.class,program.id,plan.get("operationId"),input.sequence())==0,409,"WEB_ACTION_OPERATION_REPLAY");
      String boundRecord=allocatedRecord(program,prior,sourceAllocationId,sourceScope,sourceBinding(program,preview,input.sequence(),input.siteSessionId(),sourceScope,sourceProof));
      String selectedRecord=null;
      boolean needsMaterial=!operation.equals("click")||"option".equals(element.role());
      if(needsMaterial) {
        require(program.recoverySourceJob==null||!operation.equals("upload"),409,"WEB_ACTION_RECOVERY_REUPLOAD_FORBIDDEN");
        require(!prior.isEmpty(),409,"WEB_ACTION_MATERIAL_NOT_RESOLVED");var lease=prior.getFirst();
        validateLease(lease,input.siteSessionId(),input.observationHash(),observation.revision(),element.ref());
        require("prepared".equals(lease.get("state"))&&Objects.equals(plan.get("materialRef"),lease.get("material_ref"))&&Objects.equals(plan.get("sourceSha256"),lease.get("material_hash")),409,"WEB_ACTION_LEASE_ALREADY_ISSUED");
        var boundMaterials=bindings(lease);require(!multiple||boundMaterials.equals(plan.get("fileMaterials")),422,"WEB_ACTION_FILE_SET_CHANGED");
        if(program.recoverySourceJob!=null)for(var binding:boundMaterials)require(work.jdbc.queryForObject(
            "SELECT COUNT(*) FROM automation_action_lease l JOIN automation_action_program p ON p.id=l.program_id WHERE p.job_id=? AND p.member_id=? AND p.device_id=? AND l.state='verified' AND l.material_ref=? AND l.material_hash=?",
            Integer.class,program.recoverySourceJob,program.owner,program.device,binding.get("materialRef"),binding.get("sourceSha256"))==0,409,"WEB_ACTION_RECOVERY_REINPUT_FORBIDDEN");
        var materials=boundMaterials.stream().map(ref->{var value=chosen(preview,(String)ref.get("materialRef"));require(sourceHash(value).equals(ref.get("sourceSha256")),409,"MATERIAL_PREVIEW_CHANGED");return value;}).toList();
        selectedRecord=WebActionSourceGroups.recordRef(materials.getFirst());
        require(sourceScope==null||selectedRecord!=null,422,"WEB_ACTION_SOURCE_BINDING_INVALID");
        require(boundRecord==null||boundRecord.equals(selectedRecord),409,"WEB_ACTION_SOURCE_BINDING_CHANGED");
        if(readOnlyMatch) {
          require(Boolean.TRUE.equals(element.valuePresent())&&plan.get("existingFileHashes") instanceof List<?>,422,"WEB_ACTION_EXISTING_FILE_UNCONFIRMED");
          var existing=(List<?>)plan.get("existingFileHashes");var hashes=boundMaterials.stream().map(value->value.get("sourceSha256")).toList();
          require(existing.size()==hashes.size()&&new HashSet<>(existing).equals(new HashSet<>(hashes)),422,"WEB_ACTION_EXISTING_FILE_UNCONFIRMED");
        }
        for(var material:materials)validateOriginal(element,operation,material,readOnlyMatch);
        if(operation.equals("upload"))validateFiles(element,materials);
      } else require(prior.isEmpty()&&plan.get("materialRef")==null&&plan.get("sourceSha256")==null,409,"WEB_ACTION_LEASE_ALREADY_ISSUED");
      require(suggestions.bound(device,job,input.sequence(),input.siteSessionId(),input.observationHash()).equals(observation),409,"WEB_ACTION_OBSERVATION_CHANGED");
      // 한 동작의 실행권 유효 시간. 달력에서 여러 해를 넘기거나 주소 검색 결과를 기다리는 동작은 45초를 넘길 수 있어, 넣는 도중 만료로 작업이 끝났다.
      Instant expires=now().plusSeconds(120);if(expires.isAfter(program.expires))expires=program.expires;
      require(sourceScope==null||needsMaterial,422,"WEB_ACTION_SOURCE_BINDING_INVALID");
      var metadata=prior.isEmpty()?new LinkedHashMap<String,Object>():grantMetadata(prior.getFirst());
      if(sourceScope!=null){metadata.put("requests",List.of());metadata.put("sourceScopeKey",sourceScope);metadata.put("sourceRecordRef",selectedRecord);}
      metadata.putIfAbsent("requests",List.of());metadata.put("pageUrlSha256",hash((String)plan.get("pageUrl")));
      metadata.put("entryNavigationEligible",operation.equals("click")&&!needsMaterial&&!DRAFT.matcher(element.name()).find()
          &&observation.elements().stream().noneMatch(item->Set.of("input","textarea","select","option").contains(item.tag())
              ||Set.of("textbox","combobox","checkbox","radio","switch","spinbutton","listbox","option").contains(item.role())));
      String sourceMetadata=FormObservationValidator.canonical(metadata);
      String leaseId=prior.isEmpty()?UUID.randomUUID().toString():(String)prior.getFirst().get("id");
      if(prior.isEmpty()) {
        require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,program.id)<program.maxSteps,409,"WEB_ACTION_STEP_LIMIT");
        work.jdbc.update("INSERT INTO automation_action_lease(id,program_id,sequence_no,operation_id,site_session_id,observation_hash,page_revision,action_name,element_ref,plan_hash,request_grants_json,state,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'issued',?,?)",
            leaseId,program.id,input.sequence(),plan.get("operationId"),input.siteSessionId().toString(),input.observationHash(),observation.revision(),operation,element.ref(),planHash,sourceMetadata,Timestamp.from(now()),Timestamp.from(expires));
      } else require(work.jdbc.update("UPDATE automation_action_lease SET operation_id=?,plan_hash=?,read_only_match=?,request_grants_json=?,state='issued',expires_at=? WHERE id=? AND state='prepared'",plan.get("operationId"),planHash,readOnlyMatch,sourceMetadata,Timestamp.from(expires),leaseId)==1,409,"WEB_ACTION_LEASE_ALREADY_ISSUED");
      jobs.actionProgramStarted(context.owner(),job);
      // DOM 실행 lease를 먼저 발급하고, 보류된 실제 쓰기 요청은 공통 검증기 증명과 별도로 묶는다.
      return Map.of("leaseId",leaseId,"requestSha256",planHash,"expiresAt",expires.toString(),"requests",List.of());
    });
  }
  @SuppressWarnings("unchecked")
  public Map<String,Object> authorizeRequest(String device,String credential,String job,WebActionProgramInput.RequestAuthorize input) {
    var context=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    jobs.actionResumeSequence(job,input.sequence(),input.siteSessionId());
    var observation=suggestions.bound(device,job,input.sequence(),input.siteSessionId(),input.observationHash());
    var element=target(observation);var request=input.request();var proof=input.proof();
    require(observation.revision().equals(input.pageRevision()),422,"WEB_ACTION_REQUEST_SCOPE_MISMATCH");
    if(proof.protocol()==null)require(context.origin().equals(WebActionInput.origin(request.url(),false)),422,"WEB_ACTION_REQUEST_SCOPE_MISMATCH");
    else if("mrs-step.v1".equals(proof.protocol().adapter()))WebActionMrsProtocol.scope(context.origin(),(String)context.target().get("applicationUrl"),request,proof);
    else WebActionFairyProtocol.scope(context.origin(),(String)context.target().get("applicationUrl"),request,proof);
    var uri=java.net.URI.create(request.url());
    require(!Pattern.compile("(?:^|[/_-])(?:submit|finalize|purchase|checkout|delete|consent|logout)(?:$|[/_.?-])",Pattern.CASE_INSENSITIVE).matcher(uri.getRawPath()).find(),422,"WEB_ACTION_SUBMISSION_FORBIDDEN");
    var proofValue=new LinkedHashMap<>(json.convertValue(proof,Map.class));proofValue.remove("proofSha256");
    require(FormWorkspaceService.hash(Map.of("request",json.convertValue(request,Map.class),"proof",proofValue)).equals(proof.proofSha256())&&Boolean.TRUE.equals(proof.originalPreserved())&&Boolean.FALSE.equals(proof.finalSubmission())
        &&element.ref().equals(proof.elementRef()),422,"WEB_ACTION_REQUEST_PROOF_INVALID");
    String operation=operation(observation.suggestion(),element);
    boolean structured=Set.of("application/json","application/x-www-form-urlencoded","multipart/form-data").contains(request.contentType());
    // 알 수 없는 MIME을 일반 요청에 허용하지 않는다. raw 파일은 아래에서 승인 원본과 모두 일치해야 한다.
    boolean rawUpload=(!structured||proof.protocol()!=null&&"upload_bytes".equals(proof.protocol().stage()))&&operation.equals("upload")&&proof.effect().equals("file_upload");
    require(structured||rawUpload,422,"WEB_ACTION_REQUEST_CONTENT_UNSUPPORTED");
    require(switch(proof.effect()) {
      case "field_update" -> Set.of("fill","select","check").contains(operation);
      case "file_upload" -> operation.equals("upload")&&(Set.of("multipart/form-data","application/json").contains(request.contentType())||rawUpload);
      case "navigation" -> operation.equals("click")&&!proof.draftIntentVerified();
      case "draft_save" -> operation.equals("click")&&Boolean.TRUE.equals(proof.draftIntentVerified())
          &&(Pattern.compile("임시\\s*저장|\\bsave\\s+(?:a\\s+)?draft\\b",Pattern.CASE_INSENSITIVE).matcher(element.name()).find()
              ||WebActionMrsProtocol.nextDraftIntent(proof,element.name()));
      default -> false;
    },422,"WEB_ACTION_REQUEST_EFFECT_UNCONFIRMED");
    return work.tx.execute(tx->{lock(context.owner());var program=program(context.owner(),job,input.programId().toString());var preview=current(program,context);
      if(program.recoverySourceJob!=null){
        require(!"file_upload".equals(proof.effect()),409,"WEB_ACTION_RECOVERY_REUPLOAD_FORBIDDEN");
        if("draft_save".equals(proof.effect()))require(proof.protocol()!=null&&proof.protocol().recovery()!=null,422,"WEB_ACTION_RECOVERY_PROOF_REQUIRED");
        require(!"draft_save".equals(proof.effect())||!WebActionMrsProtocol.recoveryOrigin(program.origin,(String)context.target().get("applicationUrl"))
            ||DRAFT.matcher(element.name()).find(),409,"WEB_ACTION_RECOVERY_USE_DRAFT_SAVE");
      }
      var found=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE id=? AND program_id=? AND sequence_no=?",input.leaseId().toString(),program.id,input.sequence());
      require(found.size()==1,409,"WEB_ACTION_LEASE_CHANGED");var lease=found.getFirst();
      validateLease(lease,input.siteSessionId(),input.observationHash(),input.pageRevision(),proof.elementRef());
      require("issued".equals(lease.get("state"))&&input.operationId().equals(lease.get("operation_id"))&&operation.equals(lease.get("action_name"))
          &&Objects.equals(proof.sourceSha256(),lease.get("material_hash")),409,"WEB_ACTION_LEASE_CHANGED");
      require(!readOnlyMatch(lease),409,"WEB_ACTION_READ_ONLY_MATCH");
      require(request.sizeBytes()<=(lease.get("material_set_json")==null?12L:82L)*1024*1024,413,"WEB_ACTION_REQUEST_TOO_LARGE");
      Set<String> allowed=new HashSet<>();for(var material:(List<Map<String,Object>>)preview.get("materials"))allowed.add(sourceHash(material));
      require(proof.materialHashes().size()==new HashSet<>(proof.materialHashes()).size()&&allowed.containsAll(proof.materialHashes()),422,"WEB_ACTION_REQUEST_MATERIAL_OUT_OF_SCOPE");
      if(operation.equals("upload")) {
        var uploadHashes=bindings(lease).stream().map(value->(String)value.get("sourceSha256")).collect(java.util.stream.Collectors.toSet());
        require(!proof.materialHashes().isEmpty()&&uploadHashes.containsAll(proof.materialHashes()),422,"WEB_ACTION_REQUEST_FILE_SET_CHANGED");
        if(rawUpload) {
          require(proof.materialHashes().size()==1&&proof.materialHashes().getFirst().equals(request.bodySha256()),422,"WEB_ACTION_RAW_FILE_CHANGED");
          var matching=bindings(lease).stream().filter(binding->request.bodySha256().equals(binding.get("sourceSha256"))).toList();
          require(matching.size()==1,422,"WEB_ACTION_RAW_FILE_CHANGED");
          var selected=chosen(preview,(String)matching.getFirst().get("materialRef"));require("file".equals(selected.get("kind")),422,"WEB_ACTION_RAW_FILE_CHANGED");
          var file=(Map<?,?>)selected.get("file");
          require(request.sizeBytes()==((Number)file.get("sizeBytes")).longValue()&&request.contentType().equals(file.get("mimeType")),422,"WEB_ACTION_RAW_FILE_CHANGED");
        }
      } else if(proof.sourceSha256()!=null)require(proof.materialHashes().contains(proof.sourceSha256()),422,"WEB_ACTION_REQUEST_MATERIAL_MISSING");
      var grants=lease.get("request_grants_json")==null?new ArrayList<Map<String,Object>>()
          :new ArrayList<>((List<Map<String,Object>>)FormObservationValidator.read((String)lease.get("request_grants_json")).get("requests"));
      if(proof.protocol()!=null) {
        var protocol=proof.protocol();var metadata=grantMetadata(lease);
        require(hash(protocol.pageUrl()).equals(metadata.get("pageUrlSha256")),422,"WEB_ACTION_PROTOCOL_PAGE_CHANGED");
        if(operation.equals("upload"))require(bindings(lease).size()==1&&proof.materialHashes().equals(List.of(proof.sourceSha256())),422,"WEB_ACTION_PROTOCOL_FILE_CHANGED");
        if("upload_metadata".equals(protocol.stage()))require(grants.isEmpty(),409,"WEB_ACTION_PROTOCOL_SEQUENCE_INVALID");
        if("upload_bytes".equals(protocol.stage())) {
          var matches=grants.stream().filter(g->WebActionFairyProtocol.stage(g,"upload_metadata")&&g.get("protocolResponse") instanceof Map<?,?>).toList();
          require(matches.size()==1,409,"WEB_ACTION_PROTOCOL_RESPONSE_REQUIRED");
          var response=(Map<?,?>)matches.getFirst().get("protocolResponse");
          require(protocol.priorResponseSha256().equals(response.get("responseSha256"))&&protocol.issuedUrlSha256().equals(response.get("issuedUrlSha256"))
              &&protocol.fileReferenceSha256().equals(response.get("fileReferenceSha256"))&&protocol.fieldBindingSha256().equals(response.get("fieldBindingSha256"))
              &&proof.sourceSha256().equals(response.get("sourceSha256")),422,"WEB_ACTION_PROTOCOL_RESPONSE_CHANGED");
        }
      }
      Map<String,Object> recovery=null;
      if(proof.protocol()!=null&&proof.protocol().recovery()!=null){
        require("draft_save".equals(proof.protocol().stage())&&"draft_save".equals(proof.effect())
            &&Objects.equals(proof.protocol().principalSha256(),proof.protocol().recovery().principalSha256()),422,"WEB_ACTION_RECOVERY_SCOPE_CHANGED");
        recovery=validateRecovery(program,context,preview,proof.protocol().recovery(),input.siteSessionId());
        if("mrs-prepared-draft-recovery.v1".equals(proof.protocol().recovery().version())){
          require(Boolean.TRUE.equals(proof.protocol().currentDomVerified())&&proof.protocol().pageUrl().equals(proof.protocol().recovery().pageUrl()),422,"WEB_ACTION_RECOVERY_SCOPE_CHANGED");
          recovery.put("currentDomVerified",true);
        }
        require(proof.protocol().recovery().fields().stream().allMatch(f->proof.materialHashes().contains(f.sourceSha256())),422,"WEB_ACTION_RECOVERY_MATERIAL_CHANGED");
      }
      require(grants.size()<8,429,"WEB_ACTION_REQUEST_LIMIT");
      String urlHash=hash(request.url());require(grants.stream().noneMatch(g->request.method().equals(g.get("method"))&&urlHash.equals(g.get("urlSha256"))&&request.bodySha256().equals(g.get("bodySha256"))),409,"WEB_ACTION_REQUEST_ALREADY_GRANTED");
      if(operation.equals("upload"))require(grants.stream().filter(g->!WebActionFairyProtocol.stage(g,"upload_metadata")).noneMatch(g->g.get("materialHashes") instanceof List<?> hashes&&hashes.stream().anyMatch(proof.materialHashes()::contains)),409,"WEB_ACTION_FILE_ALREADY_SENT");
      var networkGrant=new LinkedHashMap<String,Object>(Map.of("method",request.method(),"urlSha256",urlHash,"bodySha256",request.bodySha256(),"sizeBytes",request.sizeBytes(),"proofSha256",proof.proofSha256(),"effect",proof.effect(),"materialHashes",proof.materialHashes()));
      if(proof.protocol()!=null)networkGrant.put("protocol",WebActionFairyProtocol.metadata(proof.protocol()));if(recovery!=null)networkGrant.put("recovery",recovery);grants.add(networkGrant);
      var metadata=grantMetadata(lease);metadata.put("requests",grants);
      work.jdbc.update("UPDATE automation_action_lease SET request_grants_json=? WHERE id=?",FormObservationValidator.canonical(metadata),lease.get("id"));
      return Map.of("leaseId",lease.get("id"),"method",request.method(),"url",request.url(),"bodySha256",request.bodySha256(),
          "maxBytes",request.sizeBytes(),"count",1,"proofSha256",proof.proofSha256(),"expiresAt",PcQuestionService.instant(lease,"expires_at").toString());
    });
  }
  /** PC가 직접 검증한 metadata 응답을 먼저 기록한다. 서명 URL·파일명·인증 원문은 저장하지 않는다. */
  @SuppressWarnings("unchecked")
  public Map<String,Object> protocolResponse(String device,String credential,String job,WebActionProgramInput.ProtocolResponse input) {
    var context=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    jobs.actionResumeSequence(job,input.sequence(),input.siteSessionId());
    var observation=suggestions.bound(device,job,input.sequence(),input.siteSessionId(),input.observationHash());
    require("https://kimm.fairy.im".equals(context.origin())&&observation.revision().equals(input.pageRevision())&&"upload".equals(operation(observation.suggestion(),target(observation))),422,"WEB_ACTION_PROTOCOL_SCOPE_INVALID");
    String issuedHash=WebActionFairyProtocol.issuedUrlHash(input.issuedUrl());
    var response=new LinkedHashMap<String,Object>();response.put("responseSha256",input.responseSha256());response.put("issuedUrlSha256",issuedHash);
    response.put("fileReferenceSha256",input.fileReferenceSha256());response.put("sourceSha256",input.sourceSha256());response.put("fieldBindingSha256",input.fieldBindingSha256());response.put("responseStatus",input.responseStatus());
    return work.tx.execute(tx->{lock(context.owner());var program=program(context.owner(),job,input.programId().toString());current(program,context);
      var found=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE id=? AND program_id=? AND sequence_no=?",input.leaseId().toString(),program.id,input.sequence());
      require(found.size()==1,409,"WEB_ACTION_LEASE_CHANGED");var lease=found.getFirst();
      validateLease(lease,input.siteSessionId(),input.observationHash(),input.pageRevision(),target(observation).ref());
      require("issued".equals(lease.get("state"))&&!readOnlyMatch(lease)&&"upload".equals(lease.get("action_name"))&&input.operationId().equals(lease.get("operation_id"))
          &&input.sourceSha256().equals(lease.get("material_hash"))&&bindings(lease).size()==1,409,"WEB_ACTION_LEASE_CHANGED");
      var metadata=grantMetadata(lease);var grants=(List<Map<String,Object>>)metadata.getOrDefault("requests",List.of());
      var matching=grants.stream().filter(g->WebActionFairyProtocol.stage(g,"upload_metadata")&&input.metadataRequestProofSha256().equals(g.get("proofSha256"))).toList();
      require(matching.size()==1,409,"WEB_ACTION_PROTOCOL_METADATA_REQUIRED");var grant=matching.getFirst();
      require(input.fieldBindingSha256().equals(((Map<?,?>)grant.get("protocol")).get("fieldBindingSha256"))&&List.of(input.sourceSha256()).equals(grant.get("materialHashes")),422,"WEB_ACTION_PROTOCOL_RESPONSE_CHANGED");
      if(grant.get("protocolResponse")!=null)require(grant.get("protocolResponse").equals(response),409,"WEB_ACTION_PROTOCOL_RESPONSE_CONFLICT");
      else {require(grants.size()==1,409,"WEB_ACTION_PROTOCOL_SEQUENCE_INVALID");grant.put("protocolResponse",response);
        work.jdbc.update("UPDATE automation_action_lease SET request_grants_json=? WHERE id=?",FormObservationValidator.canonical(metadata),lease.get("id"));}
      return Map.of("leaseId",lease.get("id"),"responseSha256",input.responseSha256(),"issuedUrlSha256",issuedHash,"fileReferenceSha256",input.fileReferenceSha256(),"accepted",true);
    });
  }
  public Map<String,Object> record(String device,String credential,String job,WebActionProgramInput.Result input) {
    require(!input.submissionAuthorized(),422,"WEB_ACTION_SUBMISSION_FORBIDDEN");
    long owner=jobs.actionProgramAcknowledgementOwner(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    String resultHash=hash(canonical(input));
    var replay=work.tx.execute(tx->{lock(owner);return recordedResult(owner,job,input.programId().toString(),resultHash);});
    if(replay!=null)return replay;
    var context=jobs.actionProgramContext(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    return work.tx.execute(tx->{lock(owner);var raced=recordedResult(owner,job,input.programId().toString(),resultHash);if(raced!=null)return raced;
      var program=program(context.owner(),job,input.programId().toString());var preview=current(program,context);
      var summary=new ArrayList<Map<String,Object>>();var seen=new HashSet<String>();
      for(var receipt:input.receipts()) {
        require(Boolean.FALSE.equals(receipt.get("submissionAuthorized"))&&job.equals(receipt.get("jobId"))&&input.expectedOwnerId().equals(receipt.get("ownerId")),422,"WEB_ACTION_RECEIPT_INVALID");
        String action=Objects.toString(receipt.get("action"),"");if(Set.of("done","needs_user_input").contains(action))continue;
        require(receipt.get("operationId") instanceof String id&&id.matches("[a-f0-9]{64}"),422,"WEB_ACTION_RECEIPT_INVALID");
        var leases=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND operation_id=?",program.id,receipt.get("operationId"));
        require(leases.size()==1,422,"WEB_ACTION_RECEIPT_UNKNOWN");var lease=leases.getFirst();
        require(Objects.equals(lease.get("page_revision"),receipt.get("pageRevision"))&&Objects.equals(lease.get("element_ref"),receipt.get("elementRef")),422,"WEB_ACTION_RECEIPT_CHANGED");
        String receiptHash=FormWorkspaceService.hash(receipt);
        require(receiptHash.equals(lease.get("result_hash")),409,"WEB_ACTION_RECEIPT_ACK_REQUIRED");
        require(seen.add((String)receipt.get("operationId")),422,"WEB_ACTION_RECEIPT_DUPLICATE");
        var item=new LinkedHashMap<String,Object>();item.put("operationId",lease.get("operation_id"));item.put("fieldRef",lease.get("element_ref"));
        item.put("action",lease.get("action_name"));item.put("materialRef",lease.get("material_ref"));item.put("verified","verified".equals(lease.get("state")));
        if("verified".equals(lease.get("state"))&&receipt.get("network") instanceof Map<?,?> network){
          var hashes=network.get("requestHashes") instanceof List<?> rows?rows:List.of();
          item.put("network",Map.of("writeRequests",network.get("writeRequests"),"requestMethods",hashes.stream().map(raw->((Map<?,?>)raw).get("method")).toList()));
        }
        for(var grant:(List<Map<String,Object>>)grantMetadata(lease).getOrDefault("requests",List.of()))if((WebActionFairyProtocol.stage(grant,"draft_save")||WebActionMrsProtocol.stage(grant,"draft_save"))&&"verified".equals(lease.get("state"))){
          var protocol=(Map<?,?>)grant.get("protocol");item.put("saveRequested",Boolean.TRUE.equals(receipt.get("saveRequested")));
          var preservation=new LinkedHashMap<String,Object>(Map.of("adapter",protocol.get("adapter"),"beforeFormSha256",protocol.get("beforeFormSha256"),"afterFormSha256",protocol.get("afterFormSha256"),
              "principalSha256",protocol.get("principalSha256"),"originalPreserved",true,"wholeFormComplete",false));
          if(grant.get("recovery") instanceof Map<?,?> recovery)preservation.put("baselineSha256",recovery.get("currentBaselineSha256"));item.put("protocolPreservation",preservation);
          var recovery=WebActionFairyProtocol.recoverySummary(lease);if(recovery!=null)item.put("protocolRecovery",recovery);
        }
        summary.add(item);
      }
      var result=new LinkedHashMap<String,Object>();result.put("status","needs_review");result.put("persisted",false);result.put("submissionAuthorized",false);
      if(input.errorCode()!=null)result.put("errorCode",input.errorCode());
      result.put("receipts",List.copyOf(summary));
      var recovered=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",program.id).stream()
          .map(WebActionFairyProtocol::recoverySummary).filter(Objects::nonNull).toList();
      if(!recovered.isEmpty())result.put("protocolRecovery",recovered.size()==1?recovered.getFirst():recovered);
      if(input.readback()!=null)result.put("readback",validateReadback(program,input.readback()));
      if(input.completion()!=null)result.put("completion",validateCompletion(program,preview,input.completion(),input.receipts()));
      work.jdbc.update("UPDATE automation_action_program SET state='needs_review',result_hash=? WHERE id=?",resultHash,program.id);
      return jobs.actionProgramStopped(context.owner(),job,result);
    });
  }
  private Map<String,Object> recordedResult(long owner,String job,String programId,String digest) {
    var program=readProgram(owner,job,programId);
    var prior=work.jdbc.queryForList("SELECT result_hash FROM automation_action_program WHERE id=?",program.id).getFirst().get("result_hash");
    if(prior==null)return null;
    require(prior.equals(digest),409,"WEB_ACTION_RESULT_CONFLICT");
    String result=work.jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=? AND member_id=?",String.class,job,owner);
    require(result!=null,409,"WEB_ACTION_RESULT_UNAVAILABLE");return FormObservationValidator.read(result);
  }
  @SuppressWarnings("unchecked")
  private Map<String,Object> validateCompletion(Program program,Map<String,Object> preview,WebActionProgramInput.Completion value,List<Map<String,Object>> receipts) {
    var materials=(List<Map<String,Object>>)preview.get("materials");long files=materials.stream().filter(m->"file".equals(m.get("kind"))).count();
    require(value.approvedFileCount()==files&&value.unresolvedFiles().stream().allMatch(f->f.approvedCandidateCount()<=files),422,"WEB_ACTION_COMPLETION_CHANGED");
    for(var mismatch:value.mismatchedApproved())chosen(preview,mismatch.materialRef());
    boolean blocked=validateRemainingSources(program,materials,value.remainingSourceRecords())||!value.missingRequired().isEmpty()||!value.mismatchedApproved().isEmpty()||!value.pendingUploads().isEmpty()
        ||value.unresolvedFiles().stream().anyMatch(f->f.required()||f.approvedCandidateCount()>0);
    if(value.coverage()!=null){
      validateCoverage(program,preview,value.coverage(),receipts);var coverage=value.coverage();
      blocked|=coverage.overflow()||coverage.unprocessedFields()>0||coverage.ambiguousFields()>0
          ||coverage.existingUnverifiedFields()>0||coverage.items().stream().anyMatch(item->item.required()&&item.status().equals("unavailable"));
    }
    require(!blocked||value.blocked(),422,"WEB_ACTION_COMPLETION_INVALID");
    return json.convertValue(value,Map.class);
  }
  /** 실관찰 카드에 호환 판정된 묶음만 누락 분모로 삼는다. 일반 미사용 이력은 추가하지 않는다. */
  private boolean validateRemainingSources(Program program,List<Map<String,Object>> materials,List<WebActionProgramInput.RemainingSourceRecord> reported) {
    var leases=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",program.id);
    var eligible=new HashSet<String>();var assigned=new HashSet<String>();var confirmed=new HashSet<String>();
    var allocations=new HashMap<String,Map<String,Object>>();
    for(var lease:leases){var allocation=sourceAllocation(lease);var metadata=grantMetadata(lease);
      if(allocation!=null){allocations.put((String)lease.get("id"),allocation);for(var ref:(List<?>)allocation.get("eligibleSourceRecordRefs"))eligible.add((String)ref);}
      if(metadata.get("sourceRecordRef") instanceof String record){assigned.add(record);if("verified".equals(lease.get("state")))confirmed.add(record);}}
    eligible.removeAll(confirmed);var seen=new HashSet<String>();var groups=new WebActionSourceGroups(materials);
    for(var item:reported==null?List.<WebActionProgramInput.RemainingSourceRecord>of():reported){
      var allocation=allocations.get(item.allocationId().toString());
      require(allocation!=null&&((List<?>)allocation.get("eligibleSourceRecordRefs")).contains(item.sourceRecordRef())
          &&eligible.contains(item.sourceRecordRef())&&seen.add(item.sourceRecordRef())
          &&item.status().equals(assigned.contains(item.sourceRecordRef())?"assigned_unconfirmed":"unassigned"),422,"WEB_ACTION_SOURCE_COMPLETION_CHANGED");
      var material=materials.stream().filter(m->item.sourceRecordRef().equals(WebActionSourceGroups.recordRef(m))).findFirst().orElseThrow(()->new FormWorkspaceService.Failure(422,"WEB_ACTION_SOURCE_COMPLETION_CHANGED"));
      require(item.sourceGroupAlias().equals(groups.alias(material)),422,"WEB_ACTION_SOURCE_COMPLETION_CHANGED");
    }
    require(seen.equals(eligible),422,"WEB_ACTION_SOURCE_COMPLETION_CHANGED");return !eligible.isEmpty();
  }
  private void validateCoverage(Program program,Map<String,Object> preview,WebActionProgramInput.Coverage value,List<Map<String,Object>> receipts) {
    var counts=Map.of("confirmed",value.confirmedFields(),"unprocessed",value.unprocessedFields(),
        "ambiguous",value.ambiguousFields(),"unavailable",value.unavailableFields(),"existing_unverified",value.existingUnverifiedFields(),"inactive",value.inactiveFields(),"user_filled",value.userFilledFields());
    require(counts.values().stream().mapToInt(Integer::intValue).sum()==value.observedFields()
        &&value.items().size()==Math.min(256,value.observedFields())
        &&(value.observedFields()<=256||value.overflow())
        &&(value.observedFields()==0||value.pagesObserved()>0),422,"WEB_ACTION_COVERAGE_INVALID");
    var fieldKeys=new HashSet<String>();var pageKeys=new HashSet<String>();var recorded=new HashMap<String,Integer>();
    for(var item:value.items()) {
      require(fieldKeys.add(item.fieldKey()),422,"WEB_ACTION_COVERAGE_DUPLICATE");pageKeys.add(item.pageKey());
      recorded.merge(item.status(),1,Integer::sum);
      if(item.materialRef()!=null)chosen(preview,item.materialRef());
      if(item.status().equals("inactive"))validateInactive(program,preview,value,item,receipts);
      else require(item.triggerOperationId()==null&&item.conditionFieldKey()==null&&item.conditionStateSha256()==null&&item.conditionRelation()==null&&item.conditionTargetStateSha256()==null,
          422,"WEB_ACTION_CONDITION_EVIDENCE_INVALID");
      if(item.status().equals("confirmed")) {
        require(item.operationId()!=null&&item.materialRef()!=null,422,"WEB_ACTION_COVERAGE_EVIDENCE_REQUIRED");
        var rows=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND operation_id=? AND state='verified'",program.id,item.operationId());
        require(rows.size()==1&&bindings(rows.getFirst()).stream().anyMatch(binding->item.materialRef().equals(binding.get("materialRef"))),422,"WEB_ACTION_COVERAGE_EVIDENCE_CHANGED");
      }
    }
    require(pageKeys.size()<=value.pagesObserved(),422,"WEB_ACTION_COVERAGE_INVALID");
    for(var entry:counts.entrySet())require(value.observedFields()<=256?recorded.getOrDefault(entry.getKey(),0).equals(entry.getValue()):recorded.getOrDefault(entry.getKey(),0)<=entry.getValue(),422,"WEB_ACTION_COVERAGE_INVALID");
  }
  /** 중앙은 PC의 직접 연결·같은 노드 관찰과 이미 받은 ACK의 일치를 확인한다. 서버의 DOM 관찰이나 입력 성공이 아니다. */
  private void validateInactive(Program program,Map<String,Object> preview,WebActionProgramInput.Coverage coverage,
      WebActionProgramInput.CoverageItem item,List<Map<String,Object>> receipts) {
    require(!item.required()&&item.operationId()==null&&item.materialRef()==null&&item.triggerOperationId()!=null
        &&item.conditionFieldKey()!=null&&item.conditionStateSha256()!=null&&item.conditionTargetStateSha256()!=null&&"aria-controls".equals(item.conditionRelation())
        &&!item.fieldKey().equals(item.conditionFieldKey()),422,"WEB_ACTION_CONDITION_EVIDENCE_REQUIRED");
    var triggers=coverage.items().stream().filter(candidate->candidate.fieldKey().equals(item.conditionFieldKey())).toList();
    require(triggers.size()==1,422,"WEB_ACTION_CONDITION_TRIGGER_CHANGED");var trigger=triggers.getFirst();
    require(trigger.status().equals("confirmed")&&trigger.pageKey().equals(item.pageKey())
        &&item.triggerOperationId().equals(trigger.operationId())&&trigger.materialRef()!=null,422,"WEB_ACTION_CONDITION_TRIGGER_CHANGED");
    var rows=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND operation_id=? AND state='verified'",program.id,item.triggerOperationId());
    require(rows.size()==1,422,"WEB_ACTION_CONDITION_ACK_REQUIRED");var lease=rows.getFirst();
    require(Set.of("check","select").contains(lease.get("action_name"))&&Objects.equals(trigger.elementRef(),lease.get("element_ref"))
        &&Objects.equals(trigger.materialRef(),lease.get("material_ref")),422,"WEB_ACTION_CONDITION_TRIGGER_CHANGED");
    var original=chosen(preview,trigger.materialRef());
    require("profile".equals(original.get("kind"))&&sourceHash(original).equals(lease.get("material_hash")),422,"WEB_ACTION_CONDITION_SOURCE_CHANGED");
    var matching=receipts.stream().filter(receipt->item.triggerOperationId().equals(receipt.get("operationId"))).toList();
    require(matching.size()==1,422,"WEB_ACTION_CONDITION_ACK_REQUIRED");var receipt=matching.getFirst();
    require(FormWorkspaceService.hash(receipt).equals(lease.get("result_hash"))&&Boolean.TRUE.equals(receipt.get("verified"))
        &&"input_verified".equals(receipt.get("status"))&&item.conditionStateSha256().equals(receipt.get("afterStateSha256")),422,"WEB_ACTION_CONDITION_ACK_CHANGED");
    require(receipt.get("conditionalEffects") instanceof List<?> effects&&effects.size()<=256,422,"WEB_ACTION_CONDITION_EFFECT_REQUIRED");
    var effects=((List<?>)receipt.get("conditionalEffects")).stream().filter(value->value instanceof Map<?,?> effect&&item.fieldKey().equals(effect.get("fieldKey"))).toList();
    require(effects.size()==1,422,"WEB_ACTION_CONDITION_EFFECT_REQUIRED");var effect=(Map<?,?>)effects.getFirst();
    require("aria-controls".equals(effect.get("relation"))&&Boolean.FALSE.equals(effect.get("required"))
        &&(Boolean.TRUE.equals(effect.get("hidden"))||Boolean.TRUE.equals(effect.get("disabled")))
        &&item.conditionTargetStateSha256().equals(effect.get("stateSha256")),422,"WEB_ACTION_CONDITION_EFFECT_CHANGED");
  }
  private Map<String,Object> validateReadback(Program program,WebActionProgramInput.Readback readback) {
    var allLeases=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND state<>'prepared'",program.id);
    var appliedLeases=WebActionReadbackScope.applied(program.origin,allLeases,
        work.jdbc.queryForList("SELECT proof_json FROM automation_action_resume WHERE program_id=?",program.id));
    var entries=new ArrayList<Map<String,Object>>();
    for(var field:readback.fields())entries.add(json.convertValue(field,Map.class));
    for(var file:readback.files()) {
      require(switch(file.status()) {case "bytes_match" -> file.verificationLevel().equals("bytes");
        case "display_match" -> file.verificationLevel().equals("display");
        case "mismatch" -> Set.of("bytes","display","none").contains(file.verificationLevel());
        default -> file.verificationLevel().equals("none");},422,"WEB_ACTION_READBACK_INVALID");
      entries.add(json.convertValue(file,Map.class));
    }
    Set<Object> seen=new HashSet<>();
    for(var entry:entries) {
      require(seen.add(List.of(entry.get("operationId"),entry.get("materialRef"))),422,"WEB_ACTION_READBACK_DUPLICATE");
      var leases=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND operation_id=?",program.id,entry.get("operationId"));
      require(leases.size()==1,422,"WEB_ACTION_READBACK_UNKNOWN");var lease=leases.getFirst();
      var expected=readbackBindings(lease);
      require(expected.stream().anyMatch(binding->Objects.equals(entry.get("materialRef"),binding.get("materialRef"))&&Objects.equals(entry.get("sourceSha256"),binding.get("sourceSha256")))
          &&lease.get("result_hash")!=null,422,"WEB_ACTION_READBACK_CHANGED");
      boolean file=entry.containsKey("verificationLevel");require(expected.stream().anyMatch(binding->Objects.equals(entry.get("materialRef"),binding.get("materialRef"))&&file=="file".equals(binding.get("kind"))),422,"WEB_ACTION_READBACK_KIND_MISMATCH");
    }
    if(readback.status().equals("verified")) {
      int expected=appliedLeases.stream().mapToInt(lease->readbackBindings(lease).size()).sum();
      var appliedIds=appliedLeases.stream().map(lease->lease.get("operation_id")).collect(java.util.stream.Collectors.toSet());
      require(entries.stream().allMatch(entry->appliedIds.contains(entry.get("operationId"))),422,"WEB_ACTION_READBACK_UNAPPLIED");
      require(!entries.isEmpty()&&entries.size()==expected&&entries.stream().allMatch(e->Set.of("exact_match","bytes_match").contains(e.get("status"))),422,"WEB_ACTION_READBACK_INCOMPLETE");
    }
    Map<String,Object> result=json.convertValue(readback,Map.class);
    if(allLeases.size()!=appliedLeases.size())result.put("unappliedOperations",allLeases.size()-appliedLeases.size());
    return result;
  }
  private List<Map<String,Object>> readbackBindings(Map<String,Object> lease){
    var result=new ArrayList<Map<String,Object>>();
    for(var binding:bindings(lease)){var value=new LinkedHashMap<String,Object>(binding);value.put("kind","upload".equals(lease.get("action_name"))?"file":"field");result.add(value);}
    result.addAll(WebActionFairyProtocol.recoveryBindings(lease));return result;
  }
  public Map<String,Object> receipt(String device,String credential,String job,WebActionProgramInput.Receipt input) {
    long owner=jobs.actionProgramAcknowledgementOwner(device,credential,job,input.leaseToken(),input.expectedOwnerId());
    var replay=work.tx.execute(tx->{lock(owner);return acknowledgedReceipt(owner,job,input);});if(replay!=null)return replay;
    // 이미 발급한 행동의 결과 수신은 새 실행권 발급과 다르다. 공고 조회 장애나
    // 중단 이후에도 같은 소유자·기기·작업 임대에 묶인 원래 결과만 보존한다.
    // 작업/프로그램 만료와 상태는 변경하지 않으며 새 행동은 기존 current 검증을 거친다.
    return work.tx.execute(tx->{lock(owner);var raced=acknowledgedReceipt(owner,job,input);if(raced!=null)return raced;
      jobs.actionProgramAcknowledgementOwner(device,credential,job,input.leaseToken(),input.expectedOwnerId());
      var program=readProgram(owner,job,input.programId().toString());
      require(program.device.equals(device),403,"INPUT_DEVICE_MISMATCH");
      var receipt=input.receipt();require(Boolean.FALSE.equals(receipt.get("submissionAuthorized"))&&job.equals(receipt.get("jobId"))
          &&input.expectedOwnerId().equals(receipt.get("ownerId"))&&receipt.get("operationId") instanceof String op&&op.matches("[a-f0-9]{64}"),422,"WEB_ACTION_RECEIPT_INVALID");
      var matches=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? AND operation_id=?",program.id,receipt.get("operationId"));
      require(matches.size()==1,422,"WEB_ACTION_RECEIPT_UNKNOWN");var lease=matches.getFirst();
      require(Objects.equals(lease.get("page_revision"),receipt.get("pageRevision"))&&Objects.equals(lease.get("element_ref"),receipt.get("elementRef"))
          &&Objects.equals(lease.get("material_ref"),receipt.get("materialRef"))&&Objects.equals(lease.get("material_hash"),receipt.get("sourceSha256")),422,"WEB_ACTION_RECEIPT_CHANGED");
      require(lease.get("material_set_json")==null?!receipt.containsKey("fileMaterials"):bindings(lease).equals(receipt.get("fileMaterials")),422,"WEB_ACTION_RECEIPT_FILE_SET_CHANGED");
      require(Objects.equals(grantMetadata(lease).get("sourceScopeKey"),receipt.get("sourceScopeKey")),422,"WEB_ACTION_SOURCE_BINDING_CHANGED");
      require(Objects.equals(grantMetadata(lease).get("sourceAllocationId"),receipt.get("sourceAllocationId")),422,"WEB_ACTION_SOURCE_ALLOCATION_CHANGED");
      var recoverySummary=WebActionFairyProtocol.recoverySummary(lease);
      if(recoverySummary!=null)require(receipt.get("protocolRecovery") instanceof Map<?,?> recovery&&FormWorkspaceService.hash(recoverySummary).equals(FormWorkspaceService.hash(recovery)),422,"WEB_ACTION_RECOVERY_RECEIPT_CHANGED");
      else require(!receipt.containsKey("protocolRecovery"),422,"WEB_ACTION_RECOVERY_RECEIPT_CHANGED");
      if(readOnlyMatch(lease))require(Boolean.TRUE.equals(receipt.get("alreadyMatched"))&&Boolean.FALSE.equals(receipt.get("writeAttempted"))
          &&receipt.get("network") instanceof Map<?,?> network&&network.get("writeRequests") instanceof Number count&&count.doubleValue()==0
          &&((List<?>)grantMetadata(lease).getOrDefault("requests",List.of())).isEmpty(),422,"WEB_ACTION_READ_ONLY_RECEIPT_INVALID");
      String digest=FormWorkspaceService.hash(receipt);
      if(lease.get("result_hash")!=null)require(digest.equals(lease.get("result_hash")),409,"WEB_ACTION_RECEIPT_CONFLICT");
      else {
        require("issued".equals(lease.get("state")),409,"WEB_ACTION_LEASE_NOT_ISSUED");
        boolean localVerified=networkReceiptMatches(lease,receipt.get("network"))
            &&!receipt.containsKey("errorCode")&&(Boolean.TRUE.equals(receipt.get("verified"))||Set.of("action_dispatched","save_requested_unverified").contains(receipt.get("status")));
        // 고르기에서 승인 값과 같은 선택지를 찾지 못해 아무것도 고르지 않은 경우는 사이트에 쓴 것이 없다. 확인되지 않은 동작으로 남기면
        // 이후 입력이 모두 거절되므로(WEB_ACTION_PRIOR_ACTION_UNCONFIRMED) 별도 상태로 닫는다. 확인된 입력으로 세지는 않는다
        // (2026-11-14 그리팅 전공 검색).
        boolean notSelected=!localVerified&&"select".equals(lease.get("action_name"))&&"PC_GENERIC_OPTION_REQUIRES_USER".equals(receipt.get("errorCode"))
            &&!Boolean.TRUE.equals(receipt.get("verified"))&&!Boolean.TRUE.equals(receipt.get("saveRequested"))
            &&(!(receipt.get("network") instanceof Map<?,?> network)||network.get("writeRequests") instanceof Number count&&count.doubleValue()==0);
        // 실행권을 받은 직후 화면이 바뀌어 동작을 시작하지 않은 경우도 사이트에 쓴 것이 없다. 같은 상태로 닫아 PC가 화면을 다시 읽고
        // 이어가게 한다(2026-11-15 그리팅 다우데이타: 112번째 판단에서 22칸을 남기고 종료).
        boolean notDispatched=!localVerified&&Set.of("PC_GENERIC_PAGE_CHANGED","PC_GENERIC_ELEMENT_CHANGED").contains(receipt.get("errorCode"))
            &&Boolean.FALSE.equals(receipt.get("writeAttempted"))&&!Boolean.TRUE.equals(receipt.get("verified"))&&!Boolean.TRUE.equals(receipt.get("saveRequested"))
            &&(!(receipt.get("network") instanceof Map<?,?> idle)||idle.get("writeRequests") instanceof Number writes&&writes.doubleValue()==0);
        work.jdbc.update("UPDATE automation_action_lease SET state=?,result_hash=? WHERE id=?",localVerified?"verified":notSelected||notDispatched?"not_selected":"needs_review",digest,lease.get("id"));
      }
      return Map.of("operationId",receipt.get("operationId"),"receiptSha256",digest,"accepted",true,"persisted",false,"submissionAuthorized",false);
    });
  }
  private Map<String,Object> acknowledgedReceipt(long owner,String job,WebActionProgramInput.Receipt input) {
    var program=readProgram(owner,job,input.programId().toString());var receipt=input.receipt();
    require(Boolean.FALSE.equals(receipt.get("submissionAuthorized"))&&job.equals(receipt.get("jobId"))
        &&input.expectedOwnerId().equals(receipt.get("ownerId"))&&receipt.get("operationId") instanceof String op&&op.matches("[a-f0-9]{64}"),422,"WEB_ACTION_RECEIPT_INVALID");
    var rows=work.jdbc.queryForList("SELECT result_hash FROM automation_action_lease WHERE program_id=? AND operation_id=?",program.id,receipt.get("operationId"));
    if(rows.isEmpty()||rows.getFirst().get("result_hash")==null)return null;
    String digest=FormWorkspaceService.hash(receipt);require(digest.equals(rows.getFirst().get("result_hash")),409,"WEB_ACTION_RECEIPT_CONFLICT");
    return Map.of("operationId",receipt.get("operationId"),"receiptSha256",digest,"accepted",true,"persisted",false,"submissionAuthorized",false);
  }
  @SuppressWarnings("unchecked")
  private boolean networkReceiptMatches(Map<String,Object> lease,Object value) {
    if(!(value instanceof Map<?,?> network)||!(network.get("writeRequests") instanceof Number number)
        ||number.doubleValue()!=number.intValue()||number.intValue()<0||number.intValue()>8)return false;
    int count=number.intValue();Object hashes=network.get("requestHashes");
    if(count==0)return hashes==null||hashes instanceof List<?> list&&list.isEmpty();
    if(!(hashes instanceof List<?> actual)||actual.size()!=count||lease.get("request_grants_json")==null)return false;
    var remaining=new ArrayList<>((List<Map<String,Object>>)FormObservationValidator.read((String)lease.get("request_grants_json")).get("requests"));
    for(Object raw:actual) {
      if(!(raw instanceof Map<?,?> row))return false;
      var found=remaining.stream().filter(g->Objects.equals(row.get("method"),g.get("method"))&&Objects.equals(row.get("urlSha256"),g.get("urlSha256"))
          &&Objects.equals(row.get("bodySha256"),g.get("bodySha256"))).findFirst();
      if(found.isEmpty())return false;remaining.remove(found.get());
    }
    return true;
  }
}
