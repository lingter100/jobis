package com.jobis.api.formobservation;

import tools.jackson.databind.ObjectMapper;
import java.util.*;

/** 실패한 입력은 그대로 두고, 당시 선택한 원본이 변하지 않았을 때만 별도 저장 승인을 준비한다. */
final class InterruptedDraftSource {
  private final FormWorkspaceService work;
  private final MaterialPreviewService materials;
  private final ObjectMapper json;
  InterruptedDraftSource(FormWorkspaceService work,MaterialPreviewService materials,ObjectMapper json){this.work=work;this.materials=materials;this.json=json;}
  private static void require(boolean ok,String code){if(!ok)throw new FormWorkspaceService.Failure(409,code);}
  @SuppressWarnings("unchecked")
  Map<String,Object> read(long owner,String device,String job,Map<String,Object> target){
    require(target.get("applicationUrl") instanceof String url&&url.matches("https://kimm\\.fairy\\.im/application/application-forms/[1-9][0-9]*\\?page=[0-4]"),"DRAFT_RECOVERY_SCOPE_UNSUPPORTED");
    var rows=work.jdbc.queryForList("SELECT j.state,j.device_id,j.target_hash,j.approval_id,a.payload FROM automation_input_job j JOIN automation_input_approval a ON a.id=j.approval_id AND a.member_id=j.member_id WHERE j.id=? AND j.member_id=?",job,owner);
    require(rows.size()==1,"DRAFT_RECOVERY_SOURCE_UNAVAILABLE");var row=rows.getFirst();
    require("needs_review".equals(row.get("state"))&&device.equals(row.get("device_id")),"DRAFT_RECOVERY_SOURCE_UNAVAILABLE");
    require(row.get("target_hash").equals(FormWorkspaceService.hash(target)),"DRAFT_TARGET_CHANGED");
      var grant=json.readValue((String)row.get("payload"),InputApprovalInput.Approval.class);
      var preview=materials.resolve(owner,grant.selection(),target);
      require("ready_for_field_review".equals(preview.get("status"))&&grant.previewHash().equals(preview.get("previewHash")),"DRAFT_RECOVERY_MATERIAL_CHANGED");
      var values=(List<Map<String,Object>>)preview.get("materials");
      require(!values.isEmpty()&&values.size()<=30&&values.stream().allMatch(v->Set.of("profile","file").contains(v.get("kind"))),"DRAFT_RECOVERY_SCOPE_UNSUPPORTED");
      // 아직 전송하지 않은 파일은 이 복구의 권한에 포함하지 않는다. 별도 입력·저장 승인으로 이어간다.
      var profiles=values.stream().filter(v->"profile".equals(v.get("kind"))).toList();
      require(!profiles.isEmpty(),"DRAFT_RECOVERY_SCOPE_UNSUPPORTED");
      var refs=profiles.stream().map(v->v.get("materialRef")).collect(java.util.stream.Collectors.toSet());
      var bindings=grant.bindings().stream().filter(b->refs.contains(b.materialRef())).toList();
      require(!bindings.isEmpty(),"DRAFT_RECOVERY_SCOPE_UNSUPPORTED");
      return Map.of("sourceHash",FormWorkspaceService.hash(List.of(job,row.get("approval_id"),grant.previewHash(),grant.bindings().stream().map(b->Map.of("fieldRef",b.fieldRef(),"materialRef",b.materialRef())).toList())),
        "selection",grant.selection(),"previewHash",grant.previewHash(),"bindings",bindings,"materials",profiles,"deferredFileCount",values.size()-profiles.size(),
        "inputJobState","needs_review","submissionAuthorized",false);
  }
  @SuppressWarnings("unchecked")
  void validate(DraftApprovalInput.Prepare input,Map<String,Object> source){
    var recovery=input.recovery();require("fairy-step.v1".equals(input.adapterId())&&recovery!=null,"DRAFT_RECOVERY_SCOPE_UNSUPPORTED");
    require(recovery.sourceHash().equals(source.get("sourceHash")),"DRAFT_RECOVERY_SOURCE_CHANGED");
    var available=new HashMap<String,Map<String,Object>>();for(var m:(List<Map<String,Object>>)source.get("materials"))available.put((String)m.get("materialRef"),m);
    var originals=new HashMap<String,String>();for(var b:(List<InputApprovalInput.Binding>)source.get("bindings"))originals.put("fairy-"+b.fieldRef().replaceFirst("^fairy",""),b.materialRef());
    var keys=new HashSet<String>();
    for(var f:recovery.fields()){
      var m=available.get(f.materialRef());require(keys.add(f.key())&&f.materialRef().equals(originals.get(f.key()))&&m!=null&&f.sha256().equals(m.get("sha256")),"DRAFT_RECOVERY_RECEIPT_MISMATCH");
    }
    require(!keys.isEmpty()&&input.questions().stream().allMatch(q->!"FILE_REFERENCE".equals(q.kind()))&&
      input.questions().stream().map(DraftApprovalInput.Question::key).toList().containsAll(keys),"DRAFT_RECOVERY_SCOPE_UNSUPPORTED");
  }
}
