package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;

class WebActionProgramRecoveryTest {
  private static final String ORIGIN="https://wins21.recruiter.co.kr",PAGE=ORIGIN+"/v1/applicant/resume-form/12?step=2",H="a".repeat(64),PRINCIPAL="b".repeat(64);
  private WebActionProgramInput.Recovery recovery(String principal){
    return new WebActionProgramInput.Recovery("mrs-prepared-draft-recovery.v1",UUID.randomUUID(),UUID.randomUUID(),H,H,principal,List.of(),PAGE);
  }
  private Map<String,Object> currentField(){
    return Map.of("operation_id","c".repeat(64),"action_name","fill","material_ref","profile:synthetic","state","verified","result_hash",H,
        "request_grants_json",FormObservationValidator.canonical(Map.of("requests",List.of(),"pageUrlSha256",FormObservationValidator.hash(PAGE))));
  }
  record Saved(Map<String,Object> lease,Map<String,Object> resume) {}
  private Saved saved(String page){
    String operation="d".repeat(64),pageHash=FormObservationValidator.hash(page);
    var protocol=Map.of("adapter","mrs-step.v1","stage","draft_save","pageUrlSha256",pageHash,"afterFormSha256",H,"principalSha256",PRINCIPAL);
    var grant=Map.of("effect","draft_save","method","PUT","bodySha256",H,"urlSha256",H,"protocol",protocol);
    var receipt=Map.<String,Object>of("operationId",operation,"stepSaveRequested",true,"saveRequested",false,"submissionAuthorized",false,"status","action_dispatched",
        "network",Map.of("writeRequests",1,"requestHashes",List.of(Map.of("method","PUT","bodySha256",H,"urlSha256",H,"responseReceived",true,"httpStatus",200))));
    var manifest=Map.of("principalSha256",PRINCIPAL,"targetSha256",H,"formSha256",H,"state","draft","fields",List.of(Map.of("key","mrs-"+"e".repeat(24),"kind","TEXT","sha256",H)));
    var readback=Map.<String,Object>of("schemaVersion","mrs-step-readback.v1","status","verified","freshContext",true,"writeRequests",0,
        "verificationLevel","stored_values_and_file_references","wholeFormComplete",false,"pageUrlSha256",pageHash,"manifest",manifest,"manifestSha256",FormWorkspaceService.hash(manifest));
    var lease=Map.<String,Object>of("operation_id",operation,"action_name","click","state","verified","result_hash",FormWorkspaceService.hash(receipt),
        "request_grants_json",FormObservationValidator.canonical(Map.of("requests",List.of(grant),"pageUrlSha256",pageHash)));
    return new Saved(lease,Map.of("proof_json",FormObservationValidator.canonical(Map.of("savedSteps",List.of(Map.of("receipt",receipt,"readback",readback))))));
  }
  @Test void excludesOnlyAnAcknowledgedAndReadbackVerifiedEarlierStep(){
    var old=saved(PAGE.replace("step=2","step=1"));var field=currentField();
    assertThat(WebActionProgramRecovery.mrsLeases(ORIGIN,List.of(old.lease(),field),List.of(old.resume()),recovery(PRINCIPAL))).containsExactly(field);
    assertThatThrownBy(()->WebActionProgramRecovery.mrsLeases(ORIGIN,List.of(old.lease(),field),List.of(),recovery(PRINCIPAL)))
        .isInstanceOfSatisfying(FormWorkspaceService.Failure.class,error->assertThat(error.code).isEqualTo("WEB_ACTION_RECOVERY_ALREADY_SAVED"));
    assertThatThrownBy(()->WebActionProgramRecovery.mrsLeases(ORIGIN,List.of(old.lease(),field),List.of(old.resume()),recovery(H)))
        .isInstanceOfSatisfying(FormWorkspaceService.Failure.class,error->assertThat(error.code).isEqualTo("WEB_ACTION_RECOVERY_SCOPE_CHANGED"));
  }
  @Test void blocksCurrentStepEvenWhenItsEarlierSaveWasReadBack(){
    var old=saved(PAGE);
    assertThatThrownBy(()->WebActionProgramRecovery.mrsLeases(ORIGIN,List.of(old.lease(),currentField()),List.of(old.resume()),recovery(PRINCIPAL)))
        .isInstanceOfSatisfying(FormWorkspaceService.Failure.class,error->assertThat(error.code).isEqualTo("WEB_ACTION_RECOVERY_ALREADY_SAVED"));
  }
  @Test void doesNotDiscardUnsavedMaterialFromAnotherPage(){
    var unrelated=new LinkedHashMap<>(currentField());unrelated.put("request_grants_json",FormObservationValidator.canonical(Map.of("requests",List.of(),"pageUrlSha256",FormObservationValidator.hash(PAGE.replace("step=2","step=3")))));
    assertThatThrownBy(()->WebActionProgramRecovery.mrsLeases(ORIGIN,List.of(unrelated),List.of(),recovery(PRINCIPAL)))
        .isInstanceOfSatisfying(FormWorkspaceService.Failure.class,error->assertThat(error.code).isEqualTo("WEB_ACTION_RECOVERY_SCOPE_CHANGED"));
  }
}
