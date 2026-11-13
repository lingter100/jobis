package com.jobis.api.formobservation;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 같은 살아 있는 세션만 재개한다. 저장 후 재조회·앱 재시작 복구와 섞지 않는다. */
@Service
public class WebActionResumeService {
  private final FormWorkspaceService work;private final InputJobService jobs;private final MaterialPreviewService previews;
  private final WebActionProgramService programs;private final ObjectMapper json;
  public WebActionResumeService(FormWorkspaceService work,InputJobService jobs,MaterialPreviewService previews,WebActionProgramService programs,ObjectMapper json) {
    this.work=work;this.jobs=jobs;this.previews=previews;this.programs=programs;this.json=json;
  }
  private static void require(boolean ok,String code){if(!ok)throw new FormWorkspaceService.Failure(409,code);}
  private Instant now(){return work.clock.instant();}
  private String canonical(Object value){var map=json.convertValue(value,Map.class);if(map.get("effectRechecks")==null)map.remove("effectRechecks");if(map.get("savedSteps")==null)map.remove("savedSteps");return FormObservationValidator.canonical(map);}
  private static String token(String original,UUID id){return FormObservationValidator.hash("generic-resume.v1\n"+original+"\n"+id);}
  private void lock(long owner){require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),"ACCOUNT_CHANGED");}
  @SuppressWarnings("unchecked")
  public Map<String,Object> resume(String device,String credential,String job,WebActionResumeInput input) {
    long owner=jobs.actionResumeOwner(device,credential,job,input.expectedOwnerId());
    String requestHash=FormObservationValidator.hash(canonical(input)),newToken=token(input.leaseToken(),input.resumeId());
    var target=jobs.actionResumeTarget(owner,job);
    return work.tx.execute(tx->{lock(owner);jobs.actionResumeOwner(device,credential,job,input.expectedOwnerId());
      var prior=work.jdbc.queryForList("SELECT * FROM automation_action_resume WHERE id=?",input.resumeId().toString());
      if(!prior.isEmpty()) {
        var saved=prior.getFirst();require(((Number)saved.get("member_id")).longValue()==owner&&job.equals(saved.get("job_id"))
            &&device.equals(saved.get("device_id"))&&requestHash.equals(saved.get("request_hash")),"WEB_ACTION_RESUME_CONFLICT");
        return response(owner,device,credential,job,input,newToken,((Number)saved.get("next_sequence")).longValue());
      }
      jobs.actionResumeValidate(owner,device,job,input.leaseToken(),target);
      var rows=work.jdbc.queryForList("SELECT * FROM automation_action_program WHERE id=? AND job_id=? AND member_id=? AND device_id=?",input.programId().toString(),job,owner,device);
      require(rows.size()==1,"WEB_ACTION_PROGRAM_CHANGED");var program=rows.getFirst();
      require(Set.of("active","needs_review").contains(program.get("state"))&&now().isBefore(PcQuestionService.instant(program,"expires_at")),"WEB_ACTION_RESUME_APPROVAL_EXPIRED");
      require(input.materialScopeHash().equals(program.get("material_scope_hash"))&&FormWorkspaceService.hash(target).equals(program.get("target_hash")),"WEB_ACTION_PROGRAM_CHANGED");
      require(input.liveSession()&&!input.submissionAuthorized(),"WEB_ACTION_RESUME_LIVE_SESSION_REQUIRED");
      var selection=json.readValue((String)program.get("selection_json"),MaterialPreviewService.Input.class);
      var preview=previews.resolve(owner,selection,target);require(program.get("preview_hash").equals(preview.get("previewHash")),"MATERIAL_PREVIEW_CHANGED");
      var leases=work.jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? ORDER BY sequence_no",input.programId().toString());
      require(leases.stream().allMatch(lease->input.siteSessionId().toString().equals(lease.get("site_session_id"))),"WEB_ACTION_RESUME_SESSION_CHANGED");
      long last=leases.stream().mapToLong(row->((Number)row.get("sequence_no")).longValue()).max().orElse(0);
      var lastResume=work.jdbc.queryForObject("SELECT MAX(next_sequence) FROM automation_action_resume WHERE job_id=?",Long.class,job);
      if(lastResume!=null)last=Math.max(last,lastResume-1);
      require(input.lastSequence()>=last,"WEB_ACTION_RESUME_SEQUENCE_CHANGED");
      var verified=new ArrayList<Map<String,Object>>();var expectedBindings=new HashMap<String,String>();
      var rechecks=new HashMap<String,WebActionResumeInput.EffectRecheck>();
      for(var proof:input.effectRechecks()==null?List.<WebActionResumeInput.EffectRecheck>of():input.effectRechecks()) {
        require(proof.receipt().get("operationId") instanceof String,"WEB_ACTION_EFFECT_RECHECK_CHANGED");
        require(rechecks.put((String)proof.receipt().get("operationId"),proof)==null,"WEB_ACTION_EFFECT_RECHECK_CHANGED");
      }
      var recheckedLeases=new ArrayList<Map<String,Object>>();
      var savedSteps=new HashMap<String,WebActionResumeInput.SavedStep>();
      for(var step:input.savedSteps()==null?List.<WebActionResumeInput.SavedStep>of():input.savedSteps()) {
        require(step.receipt().get("operationId") instanceof String,"WEB_ACTION_SAVED_STEP_CHANGED");
        require(savedSteps.put((String)step.receipt().get("operationId"),step)==null,"WEB_ACTION_SAVED_STEP_CHANGED");
      }
      for(var lease:leases) {
        if("prepared".equals(lease.get("state"))) {
          boolean allocationOnly=false;
          if(lease.get("request_grants_json") instanceof String encoded){var meta=FormObservationValidator.read(encoded);
            allocationOnly=meta.keySet().equals(Set.of("requests","sourceScopeKey","sourceRecordRef","sourceAllocationId","sourceAllocation"))
                &&List.of().equals(meta.get("requests"))&&Objects.equals(meta.get("sourceAllocationId"),lease.get("id"));}
          require(lease.get("plan_hash")==null&&(lease.get("request_grants_json")==null||allocationOnly)&&lease.get("result_hash")==null,"WEB_ACTION_PRIOR_ACTION_UNCONFIRMED");continue;
        }
        var recheck=rechecks.remove((String)lease.get("operation_id"));
        if(recheck!=null){WebActionEffectRecheck.validate((String)program.get("origin"),lease,recheck);recheckedLeases.add(lease);}
        else require("verified".equals(lease.get("state"))&&lease.get("result_hash") instanceof String,"WEB_ACTION_PRIOR_ACTION_UNCONFIRMED");
        if(lease.get("request_grants_json")!=null) {
          var grants=(List<Map<String,Object>>)FormObservationValidator.read((String)lease.get("request_grants_json")).get("requests");
          if(grants.stream().anyMatch(g->"draft_save".equals(g.get("effect")))) {
            var savedStep=savedSteps.remove((String)lease.get("operation_id"));require(savedStep!=null,"WEB_ACTION_RESUME_USE_READBACK");
            WebActionSavedStep.validate((String)program.get("origin"),lease,savedStep);
          }
        }
        verified.add(Map.of("operationId",lease.get("operation_id"),"receiptSha256",lease.get("result_hash")));
        var files=lease.get("material_set_json")==null?List.<Map<String,Object>>of():(List<Map<String,Object>>)FormObservationValidator.read((String)lease.get("material_set_json")).get("files");
        if(!files.isEmpty())for(var file:files)expectedBindings.put(lease.get("operation_id")+":"+file.get("materialRef"),(String)file.get("sourceSha256"));
        else if(lease.get("material_ref")!=null)expectedBindings.put(lease.get("operation_id")+":"+lease.get("material_ref"),(String)lease.get("material_hash"));
      }
      verified.sort(Comparator.comparing(m->(String)m.get("operationId")));
      require(rechecks.isEmpty(),"WEB_ACTION_EFFECT_RECHECK_CHANGED");
      require(savedSteps.isEmpty(),"WEB_ACTION_SAVED_STEP_CHANGED");
      var supplied=input.acknowledgements().stream().map(a->Map.<String,Object>of("operationId",a.operationId(),"receiptSha256",a.receiptSha256())).sorted(Comparator.comparing(m->(String)m.get("operationId"))).toList();
      require(verified.equals(supplied)&&FormWorkspaceService.hash(supplied).equals(input.receiptsSha256()),"WEB_ACTION_RESUME_ACK_CHANGED");
      var actual=new HashMap<String,String>();for(var item:input.verifiedOperations()) {
        require(actual.put(item.operationId()+":"+item.materialRef(),item.sourceSha256())==null,"WEB_ACTION_RESUME_PROOF_DUPLICATE");
      }
      require(expectedBindings.equals(actual),"WEB_ACTION_RESUME_CURRENT_VALUES_UNVERIFIED");
      if(input.effectRechecks()!=null)for(var recheck:input.effectRechecks())require(input.verifiedOperations().stream().anyMatch(item->
          item.operationId().equals(recheck.receipt().get("operationId"))&&item.sourceSha256().equals(recheck.sourceSha256())
          &&item.stateSha256().equals(recheck.stateSha256())),"WEB_ACTION_EFFECT_RECHECK_CHANGED");
      long sequence=input.lastSequence()+1;
      Instant until=now().plusSeconds(60),programExpires=PcQuestionService.instant(program,"expires_at");if(until.isAfter(programExpires))until=programExpires;
      var oldJob=work.jdbc.queryForList("SELECT result_json,lease_hash FROM automation_input_job WHERE id=?",job).getFirst();
      var proof=new LinkedHashMap<String,Object>();proof.put("siteSessionId",input.siteSessionId().toString());proof.put("pageRevision",input.pageRevision());
      proof.put("receiptsSha256",input.receiptsSha256());proof.put("acknowledgements",supplied);proof.put("verifiedOperations",json.convertValue(input.verifiedOperations(),List.class));proof.put("materialScopeHash",input.materialScopeHash());
      if(!recheckedLeases.isEmpty())proof.put("effectRechecks",json.convertValue(input.effectRechecks(),List.class));
      if(input.savedSteps()!=null&&!input.savedSteps().isEmpty())proof.put("savedSteps",json.convertValue(input.savedSteps(),List.class));
      work.jdbc.update("INSERT INTO automation_action_resume(id,program_id,job_id,member_id,device_id,request_hash,previous_lease_hash,renewed_lease_hash,prior_result_json,prior_program_result_hash,proof_json,next_sequence,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          input.resumeId().toString(),input.programId().toString(),job,owner,device,requestHash,oldJob.get("lease_hash"),FormObservationValidator.hash(newToken),oldJob.get("result_json"),program.get("result_hash"),FormObservationValidator.canonical(proof),sequence,Timestamp.from(now()),Timestamp.from(until));
      // 원래 실패 영수증/result_hash는 그대로 둔다. 같은 트랜잭션의 재개 원장에 후속 확인 근거를 보존한다.
      for(var lease:recheckedLeases)require(work.jdbc.update("UPDATE automation_action_lease SET state='verified' WHERE id=? AND state='needs_review' AND result_hash=?",lease.get("id"),lease.get("result_hash"))==1,"WEB_ACTION_EFFECT_RECHECK_CHANGED");
      work.jdbc.update("UPDATE automation_action_program SET state='active',result_hash=NULL WHERE id=?",input.programId().toString());
      jobs.actionResumeIssue(owner,job,newToken,until);
      return response(owner,device,credential,job,input,newToken,sequence);
    });
  }
  private Map<String,Object> response(long owner,String device,String credential,String job,WebActionResumeInput input,String token,long sequence) {
    var jobView=jobs.actionResumeView(owner,job,token);
    var program=programs.get(device,credential,job,new WebActionProgramInput.Device(token,input.expectedOwnerId(),input.programId()));
    return Map.of("job",jobView,"program",program,"resume",Map.of("id",input.resumeId().toString(),"jobId",job,"programId",input.programId().toString(),
        "lastSequence",sequence-1,"nextSequence",sequence,"receiptsSha256",input.receiptsSha256(),"pageRevision",input.pageRevision(),"siteSessionId",input.siteSessionId().toString(),"submissionAuthorized",false));
  }
}
