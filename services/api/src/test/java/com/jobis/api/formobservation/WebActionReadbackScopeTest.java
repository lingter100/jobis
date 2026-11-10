package com.jobis.api.formobservation;

import org.junit.jupiter.api.Test;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

class WebActionReadbackScopeTest {
  final String origin="https://wins21.recruiter.co.kr";
  Map<String,Object> resume(WebActionEffectRecheckTest.Fixture fixture) {
    var p=fixture.proof();return Map.of("proof_json",FormObservationValidator.canonical(Map.of("effectRechecks",List.of(Map.of(
        "receipt",p.receipt(),"stateSha256",p.stateSha256(),"sourceSha256",p.sourceSha256(),
        "fieldBindingSha256",p.fieldBindingSha256(),"verification",p.verification(),"writeAttempted",false)))));
  }
  @Test void excludesOnlyAcceptedUnappliedOperationWithoutChangingHistory() {
    var f=new WebActionEffectRecheckTest().fixture();f.lease().put("state","verified");
    var successful=new LinkedHashMap<>(f.lease());successful.put("operation_id","e".repeat(64));
    var history=FormWorkspaceService.hash(f.lease());
    assertThat(WebActionReadbackScope.applied(origin,List.of(f.lease(),successful),List.of())).hasSize(2);
    assertThat(WebActionReadbackScope.applied(origin,List.of(f.lease(),successful),List.of(resume(f)))).containsExactly(successful);
    assertThat(FormWorkspaceService.hash(f.lease())).isEqualTo(history);
  }
  @Test void doesNotTreatReusedPhotoAsUnapplied() {
    var lease=Map.<String,Object>of("operation_id","a");
    var resume=Map.<String,Object>of("proof_json",FormObservationValidator.canonical(Map.of("effectRechecks",List.of(Map.of("verification","same_live_file_bytes")))));
    assertThat(WebActionReadbackScope.applied(origin,List.of(lease),List.of(resume))).containsExactly(lease);
  }
  @Test void rejectsChangedReceiptOtherOriginAndUnacceptedState() {
    for(String change:List.of("receipt","origin","state","network")) {
      var f=new WebActionEffectRecheckTest().fixture();f.lease().put("state","verified");var resume=resume(f);
      if(change.equals("receipt"))f.lease().put("result_hash","changed");
      if(change.equals("state"))f.lease().put("state","needs_review");
      if(change.equals("network"))f.lease().put("request_grants_json",FormObservationValidator.canonical(Map.of("requests",List.of(Map.of("effect","file_upload")))));
      assertThatThrownBy(()->WebActionReadbackScope.applied(change.equals("origin")?"https://other.example":origin,List.of(f.lease()),List.of(resume)))
          .isInstanceOf(FormWorkspaceService.Failure.class);
    }
  }
}
