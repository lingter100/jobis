package com.jobis.api.formobservation;

import java.util.*;

/** 미적용으로 확인된 과거 실패는 원장에 보존하되 현재 저장값의 분모에서는 제외한다. */
final class WebActionReadbackScope {
  private WebActionReadbackScope() {}
  @SuppressWarnings("unchecked")
  static List<Map<String,Object>> applied(String origin,List<Map<String,Object>> leases,List<Map<String,Object>> resumes) {
    var excluded=new HashSet<String>();
    for(var resume:resumes) {
      var saved=FormObservationValidator.read((String)resume.get("proof_json"));
      if(!(saved.get("effectRechecks") instanceof List<?> proofs))continue;
      for(var item:proofs) {
        var p=(Map<String,Object>)item;var verification=(String)p.get("verification");
        if(!Set.of("same_live_rejected_option","same_live_rejected_value","same_live_untransferred_file").contains(verification))continue;
        var receipt=(Map<String,Object>)p.get("receipt");
        var matched=leases.stream().filter(l->Objects.equals(l.get("operation_id"),receipt.get("operationId"))).toList();
        if(matched.size()!=1||!"verified".equals(matched.getFirst().get("state")))throw new FormWorkspaceService.Failure(409,"WEB_ACTION_READBACK_SCOPE_CHANGED");
        var original=new LinkedHashMap<>(matched.getFirst());original.put("state","needs_review");
        WebActionEffectRecheck.validate(origin,original,new WebActionResumeInput.EffectRecheck(receipt,(String)p.get("stateSha256"),
            (String)p.get("sourceSha256"),(String)p.get("fileReferenceSha256"),(String)p.get("fieldBindingSha256"),verification,(Boolean)p.get("writeAttempted")));
        excluded.add((String)receipt.get("operationId"));
      }
    }
    return leases.stream().filter(lease->!excluded.contains(lease.get("operation_id"))).toList();
  }
}
