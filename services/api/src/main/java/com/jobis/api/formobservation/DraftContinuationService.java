package com.jobis.api.formobservation;

import jakarta.validation.constraints.*;
import java.sql.Timestamp;
import java.util.*;
import org.springframework.stereotype.Service;

@Service
public class DraftContinuationService {
  public record Request(@NotBlank @Size(max=19) String expectedOwnerId,@NotBlank @Pattern(regexp="[a-f0-9]{64}") String approvalHash) {}
  private final FormWorkspaceService work;
  private final InputJobService jobs;
  private final InputStepLinks links;
  public DraftContinuationService(FormWorkspaceService work,InputJobService jobs,InputStepLinks links){this.work=work;this.jobs=jobs;this.links=links;}
  private static void require(boolean ok,String code){if(!ok)throw new FormWorkspaceService.Failure(409,code);}
  public Map<String,Object> next(long owner,String id,Request request){
    require(String.valueOf(owner).equals(request.expectedOwnerId()),"ACCOUNT_CHANGED");work.enabled();
    var initial=links.source(owner,id);
    var target=work.gateway.materialTarget((String)initial.get("posting_id"),(String)initial.get("position_id"));
    return work.tx.execute(tx->{
      require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),"ACCOUNT_CHANGED");
      var source=links.source(owner,id);require(request.approvalHash().equals(source.get("grant_hash")),"DRAFT_APPROVAL_CHANGED");
      var prior=work.jdbc.queryForList("SELECT job_id FROM automation_input_step_link WHERE parent_draft_id=?",String.class,id);
      if(!prior.isEmpty())return jobs.get(owner,prior.getFirst());
      var proof=links.proof(source);require(proof!=null,"DRAFT_NEXT_STEP_UNAVAILABLE");
      require(source.get("target_hash").equals(FormWorkspaceService.hash(target)),"DRAFT_TARGET_CHANGED");
      UUID job=UUID.randomUUID();
      jobs.createWithTarget(owner,new InputJobInput.Create(job,request.expectedOwnerId(),UUID.fromString((String)source.get("device_id")),
        (String)source.get("posting_id"),(String)source.get("position_id")),target);
      work.jdbc.update("INSERT INTO automation_input_step_link(job_id,parent_draft_id,execution_url,proof_json,proof_hash,created_at) VALUES(?,?,?,?,?,?)",
        job.toString(),id,proof.get("nextUrl"),FormWorkspaceService.json(proof),FormWorkspaceService.hash(proof),Timestamp.from(work.clock.instant()));
      return jobs.get(owner,job.toString());
    });
  }
}
