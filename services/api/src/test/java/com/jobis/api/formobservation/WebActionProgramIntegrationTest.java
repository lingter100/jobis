package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:web-action-program;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none","spring.sql.init.mode=always","FORM_WORKSPACE_ENABLED=true","WEB_ACTION_PROGRAM_ENABLED=true",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-material-test-schema.sql,classpath:cover-letter-test-schema.sql,classpath:application-profile-test-schema.sql,classpath:input-approval-test-schema.sql,classpath:input-job-test-schema.sql,classpath:db/migration/V41__create_generic_action_program.sql,classpath:db/migration/V42__bind_generic_action_file_set.sql,classpath:db/migration/V43__create_generic_action_recheck.sql,classpath:db/migration/V44__create_generic_action_resume.sql,classpath:db/migration/V45__bind_source_allocation_policy.sql,classpath:db/migration/V46__bind_protocol_recovery_source.sql,classpath:db/migration/V49__record_action_approval_renewal.sql,classpath:action-lease-state-test-schema.sql"})
class WebActionProgramIntegrationTest extends InputApprovalIntegrationTest {
  @Autowired InputJobService jobs;
  @Autowired WebActionRecheckService rechecks;
  record Prepared(Map<String,Object> job,Map<String,Object> program) {}
  static void captureSyntheticModelRequest(String name,Map<?,?> value) throws java.io.IOException {
    String directory=System.getProperty("jobis.syntheticEvidenceDir");if(directory==null)return;
    var target=java.nio.file.Path.of(directory).resolve(name);
    java.nio.file.Files.writeString(target,FormObservationValidator.canonical(value),java.nio.charset.StandardCharsets.UTF_8,java.nio.file.StandardOpenOption.CREATE_NEW);
  }
  Map<String,Object> resumeInput(Prepared prepared,int sequence,List<Map<String,Object>> receipts) {
    var input=deviceBody(prepared);input.put("resumeId",UUID.randomUUID().toString());input.put("siteSessionId","00000000-0000-4000-8000-000000000214");
    input.put("lastSequence",sequence);input.put("pageRevision","b".repeat(64));input.put("materialScopeHash",prepared.program.get("materialScopeHash"));
    input.put("liveSession",true);input.put("submissionAuthorized",false);
    var acks=receipts.stream().map(r->Map.of("operationId",r.get("operationId"),"receiptSha256",FormWorkspaceService.hash(r)))
        .sorted(Comparator.comparing(a->(String)a.get("operationId"))).toList();
    input.put("acknowledgements",acks);input.put("receiptsSha256",FormWorkspaceService.hash(acks));
    input.put("verifiedOperations",receipts.stream().flatMap(r->{
      var bindings=r.containsKey("fileMaterials")?(List<Map<String,Object>>)r.get("fileMaterials"):r.get("materialRef")==null?List.<Map<String,Object>>of():List.of(Map.of("materialRef",r.get("materialRef"),"sourceSha256",r.get("sourceSha256")));
      return bindings.stream().map(b->Map.of("operationId",r.get("operationId"),"materialRef",b.get("materialRef"),"sourceSha256",b.get("sourceSha256"),"stateSha256","d".repeat(64)));
    }).toList());return input;
  }
  void stopProgram(Prepared prepared,List<Map<String,Object>> receipts) throws Exception {
    var result=deviceBody(prepared);result.put("status","needs_review");result.put("receipts",receipts);result.put("submissionAuthorized",false);
    pcAction(prepared,"result",result).andExpect(status().isOk());
  }
  Map<String,Object> verifiedFill(Prepared prepared,Map<String,Object> proposal,Map<String,Object> material) throws Exception {
    pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","fill");receipt.put("verified",true);receipt.put("status","input_verified");receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());return receipt;
  }
  Prepared readyRepeatedProfileProgram(String kind,String key) throws Exception {
    return readyRepeatedProfileProgram(kind,key,false);
  }
  Prepared readyRepeatedProfileProgram(String kind,String key,boolean allocation) throws Exception {
    String a=UUID.randomUUID().toString(),b=UUID.randomUUID().toString();
    var rows=List.of(Map.of("id",a,"kind",kind,"title","같은 이력 제목","values",Map.of(key,"원본 A","startDate","2020-03-01")),
        Map.of("id",b,"kind",kind,"title","같은 이력 제목","values",Map.of(key,"원본 B","startDate","2024-04-02")));
    mvc.perform(put("/api/v1/application-profile").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON)
        .content(json.writeValueAsBytes(Map.of("expectedOwnerId","1","revision",0,"rows",rows)))).andExpect(status().isOk());
    var input=new HashMap<>(programInput());var selection=new HashMap<>(input());selection.put("answers",List.of());selection.put("files",List.of());
    selection.put("profile",List.of(Map.of("rowId",a,"fieldKey",key,"revision",1),Map.of("rowId",b,"fieldKey",key,"revision",1),
        Map.of("rowId",a,"fieldKey","startDate","revision",1),Map.of("rowId",b,"fieldKey","startDate","revision",1)));
    if(allocation){var reversed=new ArrayList<>((List<?>)selection.get("profile"));Collections.reverse(reversed);selection.put("profile",reversed);
      input.put("sourceAllocationPolicy",Map.of("version","source-record-allocation.v1","defaultOrder","approved_display_order","constraintsFirst",true));}
    var preview=body(preview(selection,1).andExpect(status().isOk()));input.put("selection",selection);input.put("previewHash",preview.get("previewHash"));
    String job=UUID.randomUUID().toString();var program=body(approveProgram(job,input).andExpect(status().isOk()));
    assertThat(body(preview(selection,1).andExpect(status().isOk())).get("previewHash")).isEqualTo(preview.get("previewHash"));
    return new Prepared((Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential"),true).get("job"),program);
  }
  Map<String,Object> sourceProposal(Prepared prepared,int sequence) throws Exception {
    var request=proposalInput(prepared,sequence);request.put("elements",List.of(
        Map.of("ref","e0","tag","input","role","textbox","name","회사명","context","경력","valuePresent",false),
        Map.of("ref","e1","tag","input","role","textbox","type","date","name","입사일","context","경력","valuePresent",false)));
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","fill","element_ref","e0"),"synthetic"));
    return body(pcAction(prepared,"suggest",request).andExpect(status().isOk()));
  }
  Map<String,Object> sourceInput(Prepared prepared,Map<String,Object> proposal,String scope,boolean complete) {
    var value=bound(prepared,proposal);value.put("sourceScopeKey",scope);
    value.put("sourceGroupObservation",Map.of("schemaVersion","source-group-observation.v1","sourceScopeKey",scope,"fieldRefs",List.of("e0","e1"),
        "label","경력","descriptions",List.of(),"instructions",List.of("경력을 입력하세요"),"instructionCoverage",Map.of("complete",complete,"reasons",complete?List.of():List.of("unobserved_frame")),
        "repeatEvidence",Map.of("kind","sibling_structure"),"orderConstraint",Map.of("mode","unknown","evidenceLabels",List.of()),"otherOccupiedGroups",List.of()));return value;
  }
  void compatibleSources() {
    when(gateway.suggestSourceRecords(any())).thenAnswer(call->{var value=(Map<String,Object>)call.getArgument(0);
      assertThat(FormObservationValidator.canonical(value)).doesNotContain("원본 A","원본 B","2020-03-01","2024-04-02","profile:");
      var refs=((List<Map<String,Object>>)value.get("records")).stream().map(r->r.get("record_ref")).toList();
      return Map.of("contract_version","source-record-match.v1","model_ref","source-synthetic","compatible_refs",refs,"uncertain_refs",List.of(),"constraint_status","none_confirmed");});
  }
  @Test void allocationUsesApprovedDisplayOrderAndBindsResolvePlanAndAcknowledgement() throws Exception {
    var prepared=readyRepeatedProfileProgram("EMPLOYMENT","company",true);compatibleSources();
    var program=body(pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isOk()));
    var policy=(Map<?,?>)program.get("sourceAllocationPolicy");var order=(List<?>)policy.get("sourceRecordOrder");
    var inventory=(List<Map<String,Object>>)program.get("approvedMaterials");assertThat(order.getFirst()).isNotEqualTo(inventory.getFirst().get("sourceRecordRef"));
    var first=sourceProposal(prepared,1);String scope="a".repeat(64);var request=sourceInput(prepared,first,scope,true);
    var allocation=body(pcAction(prepared,"allocate-source",request).andExpect(status().isOk()));
    assertThat(allocation.get("selectionMode")).isEqualTo("approved_display_order");assertThat(allocation.get("sourceRecordRef")).isEqualTo(order.getFirst());
    assertThat(allocation.get("inputAuthorized")).isEqualTo(false);assertThat(allocation.get("groupObservationSha256")).isEqualTo(FormWorkspaceService.hash(request.get("sourceGroupObservation")));
    assertThat(body(pcAction(prepared,"allocate-source",request).andExpect(status().isOk()))).isEqualTo(allocation);verify(gateway,times(1)).suggestSourceRecords(any());
    var resolve=bound(prepared,first);resolve.put("sourceScopeKey",scope);resolve.put("sourceAllocationId",allocation.get("allocationId"));
    when(gateway.suggestMaterials(any())).thenAnswer(call->{var item=(Map<?,?>)((List<?>)((Map<?,?>)call.getArgument(0)).get("items")).getFirst();
      var candidates=(List<Map<String,Object>>)item.get("candidates");assertThat(candidates).hasSize(2);
      int index=candidates.getFirst().get("label").toString().contains("회사명")?0:1;
      return Map.of("contract_version","material-match.v1","model_ref","synthetic","suggestions",List.of(Map.of("field_ref","q0","material_ref","r"+index)));});
    var material=body(pcAction(prepared,"resolve",resolve).andExpect(status().isOk()));assertThat(material.get("sourceRecordRef")).isEqualTo(order.getFirst());
    var authorization=authorization(prepared,first,material);var plan=(Map<String,Object>)authorization.get("plan");plan.put("sourceScopeKey",scope);plan.put("sourceAllocationId",allocation.get("allocationId"));authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));receipt.put("pageRevision",first.get("pageRevision"));
    receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));receipt.put("action","fill");receipt.put("verified",true);receipt.put("status","input_verified");
    receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);receipt.put("sourceScopeKey",scope);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isUnprocessableContent());
    receipt.put("sourceAllocationId",allocation.get("allocationId"));pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    var second=sourceProposal(prepared,2);var secondAllocation=body(pcAction(prepared,"allocate-source",sourceInput(prepared,second,"c".repeat(64),true)).andExpect(status().isOk()));
    assertThat(secondAllocation.get("sourceRecordRef")).isEqualTo(order.get(1));assertThat(secondAllocation.get("selectionMode")).isEqualTo("model_unique");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=? AND state='issued'",Integer.class,prepared.program.get("id"))).isZero();
    var completion=new LinkedHashMap<String,Object>();completion.put("schemaVersion","generic-completion.v1");completion.put("blocked",false);completion.put("approvedFileCount",0);
    for(String key:List.of("missingRequired","mismatchedApproved","pendingUploads","unresolvedFiles","remainingSourceRecords"))completion.put(key,List.of());
    var stopped=deviceBody(prepared);stopped.put("status","needs_review");stopped.put("receipts",List.of(receipt));stopped.put("submissionAuthorized",false);stopped.put("completion",completion);
    pcAction(prepared,"result",stopped).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_COMPLETION_CHANGED"));
    var remaining=new LinkedHashMap<String,Object>(Map.of("sourceRecordRef",order.get(1),"sourceGroupAlias",secondAllocation.get("sourceGroupAlias"),"status","assigned_unconfirmed","allocationId",allocation.get("allocationId")));
    completion.put("remainingSourceRecords",List.of(remaining));
    pcAction(prepared,"result",stopped).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_COMPLETION_INVALID"));
    completion.put("blocked",true);remaining.put("sourceGroupAlias","g99");
    pcAction(prepared,"result",stopped).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_COMPLETION_CHANGED"));
    remaining.put("sourceGroupAlias",secondAllocation.get("sourceGroupAlias"));
    pcAction(prepared,"result",stopped).andExpect(status().isOk()).andExpect(jsonPath("$.completion.blocked").value(true))
        .andExpect(jsonPath("$.completion.remainingSourceRecords[0].status").value("assigned_unconfirmed"));
  }
  @Test void sourceAllocationDoesNotAssumeOrderForIncompleteOrAmbiguousCards() throws Exception {
    var prepared=readyRepeatedProfileProgram("EDUCATION","school",true);compatibleSources();var first=sourceProposal(prepared,1);
    pcAction(prepared,"allocate-source",sourceInput(prepared,first,"a".repeat(64),false)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_RECORD_UNCERTAIN"));
    doReturn(Map.of("contract_version","source-record-match.v1","model_ref","synthetic","compatible_refs",List.of("g0"),"uncertain_refs",List.of("g1"),"constraint_status","none_confirmed")).when(gateway).suggestSourceRecords(any());
    pcAction(prepared,"allocate-source",sourceInput(prepared,first,"a".repeat(64),true)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_RECORD_UNCERTAIN"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isZero();
  }
  @Test void newSourceAllocationRequiresExplicitOtherGroupObservationBeforeModelOrLease() throws Exception {
    var prepared=readyRepeatedProfileProgram("EMPLOYMENT","company",true);compatibleSources();
    var request=sourceInput(prepared,sourceProposal(prepared,1),"a".repeat(64),true);
    var group=new LinkedHashMap<>((Map<String,Object>)request.get("sourceGroupObservation"));group.remove("otherOccupiedGroups");request.put("sourceGroupObservation",group);
    pcAction(prepared,"allocate-source",request).andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_GROUP_OBSERVATION_REQUIRED"));
    verify(gateway,never()).suggestSourceRecords(any());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isZero();
    group.put("otherOccupiedGroups",List.of());pcAction(prepared,"allocate-source",request).andExpect(status().isOk());
  }
  @Test void oldProgramHasNoImplicitSourceOrderPolicy() throws Exception {
    var prepared=readyRepeatedProfileProgram("EDUCATION","school");var program=body(pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isOk()));
    assertThat(program).doesNotContainKeys("sourceAllocationContract","sourceAllocationPolicy");
    assertThat(jdbc.queryForObject("SELECT source_allocation_policy_json FROM automation_action_program WHERE id=?",String.class,prepared.program.get("id"))).isNull();
    pcAction(prepared,"allocate-source",sourceInput(prepared,sourceProposal(prepared,1),"a".repeat(64),true)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_POLICY_NOT_APPROVED"));
    verify(gateway,never()).suggestSourceRecords(any());
  }
  @Test void repeatedSchoolsKeepOriginalRecordAndFieldInProgramAndModelCatalog() throws Exception {
    var prepared=readyRepeatedProfileProgram("EDUCATION","school");
    var program=body(pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isOk()));
    var inventory=(List<Map<String,Object>>)program.get("approvedMaterials");assertThat(inventory).hasSize(4);
    assertThat(inventory.get(0).get("sourceRecordRef")).isEqualTo(inventory.get(2).get("sourceRecordRef")).isNotEqualTo(inventory.get(1).get("sourceRecordRef"));
    assertThat(inventory.get(1).get("sourceRecordRef")).isEqualTo(inventory.get(3).get("sourceRecordRef"));
    assertThat(inventory).extracting(i->i.get("sourceFieldKey")).containsExactly("school","school","startDate","startDate");
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{var data=(Map<String,Object>)call.getArgument(0);
      var candidates=(List<Map<String,Object>>)data.get("materials");
      assertThat(candidates.get(0).get("label")).asString().contains("g0");assertThat(candidates.get(2).get("label")).asString().contains("g0");
      assertThat(candidates.get(1).get("label")).asString().contains("g1");assertThat(FormObservationValidator.canonical(data)).doesNotContain("原本", "원본 A","원본 B","2020-03-01","profile:");
      captureSyntheticModelRequest("actions-grouped.json",data);
      return new FormWorkspaceGateway.ActionSuggestion(Map.of("action","fill","element_ref","e0"),"group-test");});
    pcAction(prepared,"suggest",proposalInput(prepared,1)).andExpect(status().isOk());
  }
  @Test void acknowledgedEmploymentScopeRestrictsLaterDatesAndRejectsChangedProof() throws Exception {
    var prepared=readyRepeatedProfileProgram("EMPLOYMENT","company");var first=proposal(prepared,1);var material=resolve(prepared,first);String scope="a".repeat(64);
    var authorization=authorization(prepared,first,material);var plan=(Map<String,Object>)authorization.get("plan");plan.put("sourceScopeKey",scope);authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",first.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","fill");receipt.put("verified",true);receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);receipt.put("sourceScopeKey",scope);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    var second=proposal(prepared,2);var input=bound(prepared,second);input.put("sourceScopeKey",scope);
    pcAction(prepared,"resolve",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_BINDING_REQUIRED"));
    var proof=new HashMap<String,Object>(Map.of("sourceRecordRef",material.get("sourceRecordRef"),"sourceScopeKey",scope,"receipt",receipt));input.put("sourceBinding",proof);
    when(gateway.suggestMaterials(any())).thenAnswer(call->{var data=(Map<?,?>)call.getArgument(0);var item=(Map<?,?>)((List<?>)data.get("items")).getFirst();
      var candidates=(List<Map<String,Object>>)item.get("candidates");assertThat(candidates).hasSize(2);
      assertThat(candidates).allSatisfy(value->assertThat(value.get("label")).asString().contains("g0"));
      captureSyntheticModelRequest("materials-grouped-bound.json",data);
      return Map.of("contract_version","material-match.v1","model_ref","text-test","suggestions",List.of(Map.of("field_ref","q0","material_ref","r1")));});
    var date=body(pcAction(prepared,"resolve",input).andExpect(status().isOk()));assertThat(date.get("text")).isEqualTo("2020-03-01");
    assertThat(date.get("sourceRecordRef")).isEqualTo(material.get("sourceRecordRef"));assertThat(date.get("sourceFieldKey")).isEqualTo("startDate");
    var changed=new LinkedHashMap<>(receipt);changed.put("sourceScopeKey","b".repeat(64));proof.put("receipt",changed);
    pcAction(prepared,"resolve",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_BINDING_INVALID"));
    proof.put("receipt",receipt);proof.put("sourceRecordRef","profile:"+UUID.randomUUID());
    pcAction(prepared,"resolve",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_BINDING_CHANGED"));
    proof.put("sourceRecordRef",material.get("sourceRecordRef"));
    var nextAuthorization=authorization(prepared,second,date);var nextPlan=(Map<String,Object>)nextAuthorization.get("plan");
    nextPlan.put("operationId","e".repeat(64));nextPlan.put("sourceScopeKey",scope);
    nextAuthorization.put("requestSha256",FormWorkspaceService.hash(nextPlan));
    pcAction(prepared,"authorize",nextAuthorization).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_BINDING_REQUIRED"));
    nextPlan.put("sourceBinding",proof);nextAuthorization.put("requestSha256",FormWorkspaceService.hash(nextPlan));
    pcAction(prepared,"authorize",nextAuthorization).andExpect(status().isOk());
    var nextReceipt=new LinkedHashMap<>(receipt);nextReceipt.put("operationId","e".repeat(64));nextReceipt.put("materialRef",date.get("materialRef"));nextReceipt.put("sourceSha256",date.get("sha256"));
    nextReceipt.remove("sourceScopeKey");ack.put("receipt",nextReceipt);
    pcAction(prepared,"receipt",ack).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_SOURCE_BINDING_CHANGED"));
    nextReceipt.put("sourceScopeKey",scope);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT result_hash FROM automation_action_lease WHERE operation_id=?",String.class,"f".repeat(64))).isEqualTo(FormWorkspaceService.hash(receipt));
  }
  @Test void sourceModelsSurviveFinalRecordAndReplayWithoutChangingReceipts() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    var receipt=verifiedFill(prepared,proposal,material);var original=jdbc.queryForObject("SELECT result_hash FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"));
    var input=deviceBody(prepared);input.put("status","needs_review");input.put("receipts",List.of(receipt));input.put("submissionAuthorized",false);
    var result=body(pcAction(prepared,"result",input).andExpect(status().isOk()));
    var trace=(List<Map<String,Object>>)result.get("modelTrace");
    assertThat(trace).extracting(t->t.get("role")).containsExactly("action","text_material");
    assertThat(trace).allSatisfy(t->assertThat(t.get("modelRef")).isEqualTo("synthetic"));
    assertThat(body(pcAction(prepared,"result",input).andExpect(status().isOk()))).isEqualTo(result);
    assertThat(jdbc.queryForObject("SELECT result_hash FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(original);
    assertThat(FormObservationValidator.canonical(trace)).doesNotContain("credential","leaseToken","question");
  }
  @Test void failedMaterialKeepsItsOwnModelAndUnknownTransportDoesNotInventOne() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);
    when(gateway.suggestMaterials(any())).thenThrow(new FormWorkspaceGateway.ModelFailure(503,"MATERIAL_TOKENIZER_UNAVAILABLE","text-checkpoint"));
    pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isServiceUnavailable());
    when(gateway.suggestAction(any(),anyString())).thenThrow(new FormWorkspaceService.Failure(503,"WEB_ACTION_PROVIDER_UNAVAILABLE"));
    pcAction(prepared,"suggest",proposalInput(prepared,2)).andExpect(status().isServiceUnavailable());
    stopProgram(prepared,List.of());
    var result=FormObservationValidator.read(jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id")));
    var trace=(List<Map<String,Object>>)result.get("modelTrace");assertThat(trace).hasSize(3);
    assertThat(trace.get(1)).containsEntry("role","text_material").containsEntry("modelRef","text-checkpoint").containsEntry("errorCode","MATERIAL_TOKENIZER_UNAVAILABLE");
    assertThat(trace.get(2)).containsEntry("role","action").containsEntry("modelRef",null);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isZero();
  }
  @Test void fileSetModelIsSeparateFromActionModel() throws Exception {
    var prepared=readyFileProgram();var proposal=multipleProposal(prepared,false);
    when(gateway.suggestMaterialSet(any())).thenReturn(Map.of("contract_version","material-set-match.v1","model_ref","file-checkpoint","material_refs",List.of("r0","r1")));
    pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isOk());stopProgram(prepared,List.of());
    var result=FormObservationValidator.read(jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id")));
    assertThat((List<Map<String,Object>>)result.get("modelTrace")).anySatisfy(t->assertThat(t).containsEntry("role","file_material").containsEntry("modelRef","file-checkpoint"));
  }
  @Test void undispatchedActionAfterPageChangeDoesNotBlockNextAuthorization() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","fill");receipt.put("status","needs_review");receipt.put("errorCode","PC_GENERIC_PAGE_CHANGED");receipt.put("writeAttempted",false);receipt.put("submissionAuthorized",false);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT state FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("not_selected");
    // 쓰기를 시작한 뒤의 같은 오류는 확인되지 않은 동작으로 남는다.
    var next=proposal(prepared,2);var nextMaterial=resolve(prepared,next);var authorize=authorization(prepared,next,nextMaterial);
    var plan=(Map<String,Object>)authorize.get("plan");plan.put("operationId","e".repeat(64));authorize.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorize).andExpect(status().isOk());
    var started=new LinkedHashMap<>(receipt);started.put("operationId","e".repeat(64));started.put("pageRevision",next.get("pageRevision"));started.put("writeAttempted",true);
    ack.put("receipt",started);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT state FROM automation_action_lease WHERE program_id=? AND operation_id=?",String.class,prepared.program.get("id"),"e".repeat(64))).isEqualTo("needs_review");
  }
  @Test void resumeRetainsAcknowledgedWritesAndOriginalResultWithoutExtendingApproval() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);var receipt=verifiedFill(prepared,proposal,material);
    stopProgram(prepared,List.of(receipt));
    var before=jdbc.queryForMap("SELECT result_json,lease_hash FROM automation_input_job WHERE id=?",prepared.job.get("id"));
    var actionBefore=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"));
    var input=resumeInput(prepared,1,List.of(receipt));var resumed=body(pcAction(prepared,"resume",input).andExpect(status().isOk()));
    var job=(Map<String,Object>)resumed.get("job");var program=(Map<String,Object>)resumed.get("program");
    assertThat(job.get("id")).isEqualTo(prepared.job.get("id"));assertThat(job.get("state")).isEqualTo("observing");assertThat(job.get("leaseToken")).isNotEqualTo(prepared.job.get("leaseToken"));
    assertThat(program.get("expiresAt")).isEqualTo(prepared.program.get("expiresAt"));assertThat(program.get("approvedMaterials")).isNotNull();
    assertThat(((Map<?,?>)resumed.get("resume")).get("nextSequence")).isEqualTo(2);
    assertThat(jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"))).isEqualTo(actionBefore);
    var ledger=jdbc.queryForMap("SELECT * FROM automation_action_resume WHERE id=?",input.get("resumeId"));
    assertThat(ledger.get("prior_result_json")).isEqualTo(before.get("result_json"));assertThat(ledger.get("previous_lease_hash")).isEqualTo(before.get("lease_hash"));
    assertThat(jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id"))).isEqualTo(before.get("result_json"));
    assertThat((String)ledger.get("proof_json")).doesNotContain("한글","leaseToken","credential","not-returned");
    var retry=body(pcAction(prepared,"resume",input).andExpect(status().isOk()));assertThat(((Map<?,?>)retry.get("job")).get("leaseToken")).isEqualTo(job.get("leaseToken"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_resume WHERE job_id=?",Integer.class,job.get("id"))).isEqualTo(1);
    var altered=new HashMap<>(input);altered.put("pageRevision","a".repeat(64));pcAction(prepared,"resume",altered).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_CONFLICT"));
    var next=new Prepared(job,program);pcAction(next,"suggest",proposalInput(next,1)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_SEQUENCE_CHANGED"));
    proposal(next,2);
    var old=authorization(next,proposal,material);pcAction(next,"authorize",old).andExpect(status().isConflict());
  }
  @Test void ownerCanRenewStoppedApprovalWithoutChangingReceiptsOrStartingWrites() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);var receipt=verifiedFill(prepared,proposal,material);
    stopProgram(prepared,List.of(receipt));var old=java.time.Instant.parse("2020-01-01T00:00:00Z");
    jdbc.update("UPDATE automation_input_job SET expires_at=? WHERE id=?",java.sql.Timestamp.from(old),prepared.job.get("id"));
    jdbc.update("UPDATE automation_action_program SET expires_at=? WHERE id=?",java.sql.Timestamp.from(old),prepared.program.get("id"));
    var before=jdbc.queryForMap("SELECT state,result_json,lease_hash FROM automation_input_job WHERE id=?",prepared.job.get("id"));
    var leaseBefore=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"));
    var input=Map.of("id",UUID.randomUUID().toString(),"programId",prepared.program.get("id"),"expectedOwnerId","1",
        "expectedExpiresAt",old.toString(),"materialScopeHash",prepared.program.get("materialScopeHash"));
    String path="/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-program/renew";
    mvc.perform(post(path).with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isForbidden());
    var renewed=body(mvc.perform(post(path).with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isOk()));
    assertThat(jdbc.queryForMap("SELECT state,result_json,lease_hash FROM automation_input_job WHERE id=?",prepared.job.get("id"))).isEqualTo(before);
    assertThat(jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"))).isEqualTo(leaseBefore);
    var retry=body(mvc.perform(post(path).with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isOk()));
    assertThat(retry.get("expiresAt")).isEqualTo(renewed.get("expiresAt"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_approval_renewal WHERE job_id=?",Integer.class,prepared.job.get("id"))).isEqualTo(1);
    var resumed=body(pcAction(prepared,"resume",resumeInput(prepared,1,List.of(receipt))).andExpect(status().isOk()));
    assertThat(((Map<?,?>)resumed.get("program")).get("expiresAt")).isEqualTo(renewed.get("expiresAt"));
  }
  @Test void renewalRejectsChangedMaterialAndRevokedProgram() throws Exception {
    var prepared=readyProgram();stopProgram(prepared,List.of());
    var input=Map.of("id",UUID.randomUUID().toString(),"programId",prepared.program.get("id"),"expectedOwnerId","1",
        "expectedExpiresAt",prepared.program.get("expiresAt"),"materialScopeHash",prepared.program.get("materialScopeHash"));
    String path="/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-program/renew";
    jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);
    mvc.perform(post(path).with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isConflict());
    jdbc.update("UPDATE automation_action_program SET state='revoked' WHERE id=?",prepared.program.get("id"));
    mvc.perform(post(path).with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input)))
        .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RENEW_CHANGED"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_approval_renewal WHERE job_id=?",Integer.class,prepared.job.get("id"))).isZero();
  }
  @Test void readOnlyPreparedLeaseCanResumeButOldSequenceCannotAuthorize() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);stopProgram(prepared,List.of());
    var input=resumeInput(prepared,1,List.of());var response=body(pcAction(prepared,"resume",input).andExpect(status().isOk()));
    var next=new Prepared((Map<String,Object>)response.get("job"),(Map<String,Object>)response.get("program"));
    pcAction(next,"authorize",authorization(next,proposal,material)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_SEQUENCE_CHANGED"));
    var changed=proposalInput(next,2);changed.put("siteSessionId",UUID.randomUUID().toString());pcAction(next,"suggest",changed).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_SESSION_CHANGED"));
    proposal(next,2);assertThat(jdbc.queryForObject("SELECT state FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("prepared");
  }
  @Test void rejectedResultAfterResumeShowsCurrentAcknowledgementsWithoutChangingOriginalEvidence() throws Exception {
    var prepared=readyProgram();var stopped=deviceBody(prepared);stopped.put("status","needs_review");stopped.put("receipts",List.of());
    stopped.put("submissionAuthorized",false);stopped.put("errorCode","PC_INPUT_TOKENIZER_UNAVAILABLE");
    pcAction(prepared,"result",stopped).andExpect(status().isOk());
    var resumed=body(pcAction(prepared,"resume",resumeInput(prepared,1,List.of())).andExpect(status().isOk()));
    var next=new Prepared((Map<String,Object>)resumed.get("job"),(Map<String,Object>)resumed.get("program"));
    var proposal=proposal(next,2);var material=resolve(next,proposal);var receipt=verifiedFill(next,proposal,material);
    var pending=proposal(next,3);var pendingMaterial=resolve(next,pending);var authorize=authorization(next,pending,pendingMaterial);
    var plan=(Map<String,Object>)authorize.get("plan");plan.put("operationId","e".repeat(64));authorize.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(next,"authorize",authorize).andExpect(status().isOk());
    var unacknowledged=new LinkedHashMap<>(receipt);unacknowledged.put("operationId","e".repeat(64));
    var rejected=deviceBody(next);rejected.put("status","needs_review");rejected.put("receipts",List.of(receipt,unacknowledged));
    rejected.put("submissionAuthorized",false);rejected.put("errorCode","PC_GENERIC_OPTION_REQUIRES_USER");
    pcAction(next,"result",rejected).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECEIPT_ACK_REQUIRED"));
    String id=(String)next.job.get("id"),original=jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,id);
    var leases=jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? ORDER BY sequence_no",next.program.get("id"));
    jobs.fail((String)device.get("deviceId"),(String)device.get("credential"),id,new InputJobInput.Failed((String)next.job.get("leaseToken"),"PC_INPUT_ACTION_UNCONFIRMED"));
    var view=jobs.get(1,id);var current=(Map<String,Object>)view.get("result");
    assertThat(current).containsEntry("latestResultAccepted",false).containsEntry("persisted",false).containsEntry("errorCode","PC_INPUT_ACTION_UNCONFIRMED");
    assertThat((List<?>)current.get("receipts")).hasSize(1);assertThat((List<?>)current.get("unconfirmedActions")).hasSize(1);
    assertThat(current).doesNotContainKeys("completion","readback");
    assertThat((Map<String,Object>)view.get("previousResult")).containsEntry("errorCode","PC_INPUT_TOKENIZER_UNAVAILABLE");
    assertThat(jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,id)).isEqualTo(original);
    assertThat(jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=? ORDER BY sequence_no",next.program.get("id"))).isEqualTo(leases);
    assertThat(jdbc.queryForObject("SELECT result_hash FROM automation_action_program WHERE id=?",String.class,next.program.get("id"))).isNull();
  }
  @Test void resumeRejectsMissingCurrentValuesWrongAcknowledgementAndScope() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);var receipt=verifiedFill(prepared,proposal,material);stopProgram(prepared,List.of(receipt));
    var input=resumeInput(prepared,1,List.of(receipt));var altered=new HashMap<>(input);altered.put("verifiedOperations",List.of());
    pcAction(prepared,"resume",altered).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_CURRENT_VALUES_UNVERIFIED"));
    altered=new HashMap<>(input);altered.put("receiptsSha256","a".repeat(64));pcAction(prepared,"resume",altered).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_ACK_CHANGED"));
    altered=new HashMap<>(input);altered.put("materialScopeHash","a".repeat(64));pcAction(prepared,"resume",altered).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PROGRAM_CHANGED"));
    altered=new HashMap<>(input);altered.put("siteSessionId",UUID.randomUUID().toString());pcAction(prepared,"resume",altered).andExpect(status().isConflict());
    altered=new HashMap<>(input);altered.put("liveSession",false);pcAction(prepared,"resume",altered).andExpect(status().isUnprocessableContent());
    var another=pc.begin("다른 PC","other");pc.approve(1,(String)another.get("connectionCode"));
    agent(another,"jobs/"+prepared.job.get("id")+"/actions/resume",input).andExpect(status().isForbidden());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_resume",Integer.class)).isZero();
  }
  @Test void resumeRejectsOutstandingActionAndAnyKnownDraftSaveRequest() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isOk());stopProgram(prepared,List.of());
    var input=resumeInput(prepared,1,List.of());pcAction(prepared,"resume",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PRIOR_ACTION_UNCONFIRMED"));
    jdbc.update("UPDATE automation_action_lease SET state='verified',result_hash=?,request_grants_json=? WHERE program_id=?","c".repeat(64),"{\"requests\":[{\"effect\":\"draft_save\"}]}",prepared.program.get("id"));
    pcAction(prepared,"resume",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_USE_READBACK"));
  }
  @Test void resumeRejectsExpiredApprovalAndChangedOriginalMaterial() throws Exception {
    var prepared=readyProgram();stopProgram(prepared,List.of());var input=resumeInput(prepared,0,List.of());
    jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);pcAction(prepared,"resume",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
    jdbc.update("UPDATE automation_action_program SET expires_at=? WHERE id=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),prepared.program.get("id"));
    pcAction(prepared,"resume",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_APPROVAL_EXPIRED"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_resume",Integer.class)).isZero();
  }
  @Test void resumeRequiresEveryFileInAcknowledgedBundle() throws Exception {
    var prepared=readyFileProgram();var proposal=multipleProposal(prepared,false);var resolved=resolveFiles(prepared,proposal);
    pcAction(prepared,"authorize",fileAuthorization(prepared,proposal,resolved)).andExpect(status().isOk());var receipt=fileReceipt(prepared,proposal,resolved);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());stopProgram(prepared,List.of(receipt));
    var input=resumeInput(prepared,1,List.of(receipt));var missing=new HashMap<>(input);missing.put("verifiedOperations",((List<?>)input.get("verifiedOperations")).subList(0,1));
    pcAction(prepared,"resume",missing).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_CURRENT_VALUES_UNVERIFIED"));
    pcAction(prepared,"resume",input).andExpect(status().isOk());
  }
  Map<String,Object> programInput() throws Exception {
    pc.status((String)device.get("deviceId"),(String)device.get("credential"),true);
    var target=gateway.materialTarget("p","j");
    when(gateway.actionTarget("p","j")).thenReturn(new FormWorkspaceGateway.ActionTarget(target,Map.of("company","합성회사","posting","공고","position","직무")));
    var preview=body(preview(input(),1).andExpect(status().isOk()));
    return Map.of("id",UUID.randomUUID().toString(),"deviceId",device.get("deviceId"),"expectedOwnerId","1","selection",input(),"previewHash",preview.get("previewHash"),"maxSteps",20);
  }
  ResultActions approveProgram(String job,Map<String,Object> input) throws Exception {
    return mvc.perform(post("/api/v1/automation-input/jobs/"+job+"/action-program").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input)));
  }
  Prepared readyProgram() throws Exception {
    String job=UUID.randomUUID().toString();var program=body(approveProgram(job,programInput()).andExpect(status().isOk()));
    var claimed=(Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential"),true).get("job");
    assertThat(claimed.get("executionMode")).isEqualTo("generic-action.v1");return new Prepared(claimed,program);
  }
  Map<String,Object> deviceBody(Prepared prepared) {
    return new HashMap<>(Map.of("leaseToken",prepared.job.get("leaseToken"),"expectedOwnerId","1","programId",prepared.program.get("id")));
  }
  ResultActions pcAction(Prepared prepared,String action,Map<String,Object> input) throws Exception {
    return agent(device,"jobs/"+prepared.job.get("id")+"/actions/"+action,input);
  }
  Map<String,Object> proposal(Prepared prepared,int sequence) throws Exception {
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","fill","element_ref","e0"),"synthetic"));
    return body(pcAction(prepared,"suggest",proposalInput(prepared,sequence)).andExpect(status().isOk()));
  }
  Map<String,Object> proposalInput(Prepared prepared,int sequence) {
    var request=new HashMap<String,Object>();request.put("leaseToken",prepared.job.get("leaseToken"));request.put("expectedOwnerId","1");
    request.put("siteSessionId","00000000-0000-4000-8000-000000000214");request.put("pageOrigin","https://careers.example.com");request.put("pageRevision","b".repeat(64));
    request.put("sequence",sequence);request.put("goal","승인 원문 입력");request.put("history",List.of());
    request.put("elements",List.of(Map.of("ref","e0","tag","textarea","role","textbox","name","질문","valuePresent",false)));
    return request;
  }
  Map<String,Object> bound(Prepared prepared,Map<String,Object> proposal) {
    var request=deviceBody(prepared);for(String key:List.of("sequence","siteSessionId","observationHash","pageRevision"))request.put(key,proposal.get(key));
    request.put("action",proposal.get("suggestion"));return request;
  }
  Map<String,Object> resolve(Prepared prepared,Map<String,Object> proposal) throws Exception {
    when(gateway.suggestMaterials(any())).thenReturn(Map.of("contract_version","material-match.v1","model_ref","synthetic",
        "suggestions",List.of(Map.of("field_ref","q0","material_ref","r0"))));
    return body(pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isOk()));
  }
  Map<String,Object> authorization(Prepared prepared,Map<String,Object> proposal,Map<String,Object> material) {
    var plan=new LinkedHashMap<String,Object>();plan.put("operationId","f".repeat(64));plan.put("ownerId","1");plan.put("jobId",prepared.job.get("id"));
    plan.put("siteSessionId",proposal.get("siteSessionId"));plan.put("origin","https://careers.example.com");plan.put("pageUrl","https://careers.example.com/apply/step2");
    plan.put("pageRevision",proposal.get("pageRevision"));plan.put("action",proposal.get("suggestion"));plan.put("operation","fill");
    plan.put("materialRef",material.get("materialRef"));plan.put("sourceSha256",material.get("sha256"));
    var request=deviceBody(prepared);request.put("sequence",proposal.get("sequence"));request.put("siteSessionId",proposal.get("siteSessionId"));
    request.put("observationHash",proposal.get("observationHash"));request.put("plan",plan);request.put("requestSha256",FormWorkspaceService.hash(plan));return request;
  }
  @Test void entryClickAuthenticationRequiresAcknowledgementAndNoInputOrWritePermission() throws Exception {
    var prepared=readyProgram();var proposal=controlProposal(prepared,1,"click",Map.of("ref","e0","tag","a","role","link","name","지원서 수정","valuePresent",false));
    var authorization=authorization(prepared,proposal,Map.of());var plan=(Map<String,Object>)authorization.get("plan");
    plan.put("operation","click");authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    String path="jobs/"+prepared.job.get("id");var lease=Map.<String,Object>of("leaseToken",prepared.job.get("leaseToken"));
    agent(device,path+"/auth-required",lease).andExpect(status().isConflict());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("action","click");receipt.put("verified",false);
    receipt.put("status","action_dispatched");receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    var before=jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"));
    agent(device,path+"/auth-required",lease).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("waiting_auth"));
    agent(device,path+"/heartbeat",lease).andExpect(status().isOk()).andExpect(jsonPath("$.expiresAt").value(prepared.job.get("expiresAt")));
    agent(device,path+"/auth-resumed",lease).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("observing"));
    assertThat(jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"))).isEqualTo(before);
    jobs.actionProgramStarted(1,(String)prepared.job.get("id"));
    jdbc.update("UPDATE automation_action_lease SET request_grants_json=? WHERE program_id=?","{\"requests\":[{\"method\":\"POST\"}]}",prepared.program.get("id"));
    agent(device,path+"/auth-required",lease).andExpect(status().isConflict());
    jdbc.update("UPDATE automation_action_lease SET request_grants_json=?,action_name='fill' WHERE program_id=?","{\"requests\":[]}",prepared.program.get("id"));
    agent(device,path+"/auth-required",lease).andExpect(status().isConflict());
  }
  @Test void draftClickCannotBeTreatedAsPreInputNavigationEvenWithoutNetworkWrites() throws Exception {
    var prepared=readyProgram();var proposal=controlProposal(prepared,1,"click",Map.of("ref","e0","tag","button","role","button","name","임시저장","type","button","valuePresent",false));
    var authorization=authorization(prepared,proposal,Map.of());var plan=(Map<String,Object>)authorization.get("plan");
    plan.put("operation","click");authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("action","click");receipt.put("verified",false);
    receipt.put("status","save_requested_unverified");receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    agent(device,"jobs/"+prepared.job.get("id")+"/auth-required",Map.of("leaseToken",prepared.job.get("leaseToken")))
        .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_JOB_STATE_CHANGED"));
  }
  @Test void currentPageFragmentAllowsSameOriginButPreservesRevisionAndOriginalPlanHash() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    var request=authorization(prepared,proposal,material);var plan=(Map<String,Object>)request.get("plan");
    plan.put("pageUrl","https://foreign.example.com/apply#step=2");request.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_PLAN_INVALID"));
    plan.put("pageUrl","https://careers.example.com/apply#step=2");plan.put("pageRevision","c".repeat(64));request.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_PLAN_INVALID"));
    plan.put("pageRevision",proposal.get("pageRevision"));
    pcAction(prepared,"authorize",request).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_PLAN_HASH_MISMATCH"));
    request.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",request).andExpect(status().isOk()).andExpect(jsonPath("$.requestSha256").value(request.get("requestSha256")));
    assertThat(jdbc.queryForObject("SELECT plan_hash FROM automation_action_lease WHERE program_id=? AND sequence_no=1",String.class,prepared.program.get("id")))
        .isEqualTo(request.get("requestSha256"));
  }
  Prepared readyEducationProgram(String field,String value) throws Exception {
    String row=UUID.randomUUID().toString();
    mvc.perform(put("/api/v1/application-profile").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON)
        .content(json.writeValueAsBytes(Map.of("expectedOwnerId","1","revision",0,"rows",List.of(Map.of("id",row,"kind","EDUCATION","title","합성 학력","values",Map.of(field,value))))))).andExpect(status().isOk());
    var input=new HashMap<>(programInput());var selection=new HashMap<>(input());selection.put("answers",List.of());selection.put("files",List.of());
    selection.put("profile",List.of(Map.of("rowId",row,"fieldKey",field,"revision",1)));
    var preview=body(preview(selection,1).andExpect(status().isOk()));input.put("selection",selection);input.put("previewHash",preview.get("previewHash"));
    String job=UUID.randomUUID().toString();var program=body(approveProgram(job,input).andExpect(status().isOk()));
    return new Prepared((Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential"),true).get("job"),program);
  }
  Map<String,Object> controlProposal(Prepared prepared,int sequence,String action,Map<String,Object> element) throws Exception {
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action",action,"element_ref","e0"),"synthetic"));
    var request=proposalInput(prepared,sequence);request.put("elements",List.of(element));
    return body(pcAction(prepared,"suggest",request).andExpect(status().isOk()));
  }
  Prepared readyFileProgram() throws Exception {
    String otherMaterial=UUID.randomUUID().toString(),otherFile=UUID.randomUUID().toString();
    jdbc.update("INSERT INTO attachment_file(id,member_id,file_type,display_name,storage_key,mime_type,size_bytes,content_hash,created_at,updated_at,revision,upload_status) VALUES(?,1,'PROOF','graduation.pdf','not-returned-2','application/pdf',4,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,0,'READY')",otherFile,"c".repeat(64));
    jdbc.update("INSERT INTO career_material(id,member_id,category,title,is_primary,current_file_id,revision,created_at,updated_at) VALUES(?,1,'GRADUATION','졸업증명서',false,?,3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",otherMaterial,otherFile);
    jdbc.update("INSERT INTO career_material_file(member_id,material_id,file_id,version_number) VALUES(1,?,?,1)",otherMaterial,otherFile);
    String unselectedMaterial=UUID.randomUUID().toString(),unselectedFile=UUID.randomUUID().toString();
    jdbc.update("INSERT INTO attachment_file(id,member_id,file_type,display_name,storage_key,mime_type,size_bytes,content_hash,created_at,updated_at,revision,upload_status) VALUES(?,1,'PROOF','certificate.pdf','not-returned-3','application/pdf',4,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,0,'READY')",unselectedFile,"e".repeat(64));
    jdbc.update("INSERT INTO career_material(id,member_id,category,title,is_primary,current_file_id,revision,created_at,updated_at) VALUES(?,1,'CERTIFICATE','자격증',false,?,3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",unselectedMaterial,unselectedFile);
    jdbc.update("INSERT INTO career_material_file(member_id,material_id,file_id,version_number) VALUES(1,?,?,1)",unselectedMaterial,unselectedFile);
    var request=new HashMap<>(programInput());var selection=new HashMap<>(input());selection.put("files",List.of(Map.of("materialId",material,"fileId",file,"revision",3),Map.of("materialId",otherMaterial,"fileId",otherFile,"revision",3),Map.of("materialId",unselectedMaterial,"fileId",unselectedFile,"revision",3)));
    request.put("selection",selection);request.put("previewHash",body(preview(selection,1).andExpect(status().isOk())).get("previewHash"));
    String job=UUID.randomUUID().toString();var program=body(approveProgram(job,request).andExpect(status().isOk()));
    return new Prepared((Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential"),true).get("job"),program);
  }
  Map<String,Object> multipleProposal(Prepared prepared,boolean present) throws Exception {
    return controlProposal(prepared,1,"upload",Map.of("ref","e0","tag","input","role","","type","file","name","성적·졸업증명서","multiple",true,"accept",List.of(".pdf"),"valuePresent",present));
  }
  Map<String,Object> resolveFiles(Prepared prepared,Map<String,Object> proposal) throws Exception {
    when(gateway.suggestMaterialSet(any())).thenReturn(Map.of("contract_version","material-set-match.v1","material_refs",List.of("r1","r0")));
    return body(pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isOk()));
  }
  List<Map<String,Object>> fileBindings(Map<String,Object> resolved) {
    return ((List<Map<String,Object>>)resolved.get("files")).stream().map(m->Map.of("materialRef",m.get("materialRef"),"sourceSha256",m.get("sha256"))).toList();
  }
  Map<String,Object> fileAuthorization(Prepared prepared,Map<String,Object> proposal,Map<String,Object> resolved) {
    var input=authorization(prepared,proposal,resolved);var plan=(Map<String,Object>)input.get("plan");plan.put("operation","upload");plan.put("fileMaterials",fileBindings(resolved));input.put("requestSha256",FormWorkspaceService.hash(plan));return input;
  }
  Map<String,Object> fileReceipt(Prepared prepared,Map<String,Object> proposal,Map<String,Object> resolved) {
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",resolved.get("materialRef"));receipt.put("sourceSha256",resolved.get("sha256"));
    receipt.put("action","upload");receipt.put("verified",true);receipt.put("status","input_verified");receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);receipt.put("fileMaterials",fileBindings(resolved));return receipt;
  }
  Map<String,Object> fileRequest(Prepared prepared,Map<String,Object> proposal,Map<String,Object> resolved,Map<String,Object> lease,List<String> hashes,String digest) {
    var request=Map.<String,Object>of("method","POST","url","https://careers.example.com/api/upload","bodySha256",digest,"sizeBytes",100,"contentType","multipart/form-data");
    var proof=new LinkedHashMap<String,Object>();proof.put("verifier","generic-request.v1");proof.put("effect","file_upload");proof.put("elementRef","e0");proof.put("sourceSha256",resolved.get("sha256"));proof.put("materialHashes",hashes);proof.put("originalPreserved",true);proof.put("finalSubmission",false);proof.put("draftIntentVerified",false);proof.put("proofSha256",FormWorkspaceService.hash(Map.of("request",request,"proof",new LinkedHashMap<>(proof))));
    var input=deviceBody(prepared);input.put("leaseId",lease.get("leaseId"));input.put("operationId","f".repeat(64));for(String key:List.of("sequence","siteSessionId","observationHash","pageRevision"))input.put(key,proposal.get(key));input.put("request",request);input.put("proof",proof);return input;
  }
  Map<String,Object> encodedRequest(Map<String,Object> input,String mime,String bodyHash,long size) {
    var request=new LinkedHashMap<>((Map<String,Object>)input.get("request"));request.put("contentType",mime);request.put("bodySha256",bodyHash);request.put("sizeBytes",size);
    var proof=new LinkedHashMap<>((Map<String,Object>)input.get("proof"));proof.remove("proofSha256");
    proof.put("proofSha256",FormWorkspaceService.hash(Map.of("request",request,"proof",new LinkedHashMap<>(proof))));
    var changed=new HashMap<>(input);changed.put("request",request);changed.put("proof",proof);return changed;
  }
  @Test void jsonFileProofKeepsExactSelectedSetAndSingleTransmission() throws Exception {
    var prepared=readyFileProgram();var proposal=multipleProposal(prepared,false);var resolved=resolveFiles(prepared,proposal);
    var lease=body(pcAction(prepared,"authorize",fileAuthorization(prepared,proposal,resolved)).andExpect(status().isOk()));
    var bindings=fileBindings(resolved);String first=(String)bindings.getFirst().get("sourceSha256");
    var foreign=encodedRequest(fileRequest(prepared,proposal,resolved,lease,List.of("e".repeat(64)),"1".repeat(64)),"application/json","1".repeat(64),100);
    pcAction(prepared,"request-authorize",foreign).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_FILE_SET_CHANGED"));
    var request=encodedRequest(fileRequest(prepared,proposal,resolved,lease,List.of(first),"2".repeat(64)),"application/json","2".repeat(64),100);
    pcAction(prepared,"request-authorize",request).andExpect(status().isOk());
    var duplicate=encodedRequest(request,"application/json","3".repeat(64),101);
    pcAction(prepared,"request-authorize",duplicate).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_FILE_ALREADY_SENT"));
    assertThat(jdbc.queryForObject("SELECT request_grants_json FROM automation_action_lease WHERE id=?",String.class,lease.get("leaseId"))).doesNotContain("base64","proof.pdf","not-returned");
  }
  @Test void rawFileRequestRequiresExactBodyHashSizeAndOriginalMime() throws Exception {
    var prepared=readyFileProgram();var proposal=multipleProposal(prepared,false);var resolved=resolveFiles(prepared,proposal);
    var lease=body(pcAction(prepared,"authorize",fileAuthorization(prepared,proposal,resolved)).andExpect(status().isOk()));
    var chosen=((List<Map<String,Object>>)resolved.get("files")).getFirst();var metadata=(Map<String,Object>)chosen.get("file");
    String hash=(String)chosen.get("sha256");long size=((Number)metadata.get("sizeBytes")).longValue();
    var request=fileRequest(prepared,proposal,resolved,lease,List.of(hash),hash);
    pcAction(prepared,"request-authorize",encodedRequest(request,"application/pdf",hash,size+1)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RAW_FILE_CHANGED"));
    pcAction(prepared,"request-authorize",encodedRequest(request,"application/octet-stream",hash,size)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RAW_FILE_CHANGED"));
    pcAction(prepared,"request-authorize",encodedRequest(request,"application/pdf","4".repeat(64),size)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RAW_FILE_CHANGED"));
    var notFile=encodedRequest(request,"application/x-www-form-urlencoded",hash,size);pcAction(prepared,"request-authorize",notFile).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_EFFECT_UNCONFIRMED"));
    pcAction(prepared,"request-authorize",encodedRequest(request,"application/pdf",hash,size)).andExpect(status().isOk());
  }
  @Test void rawOctetStreamDoesNotActAsWildcardForOtherStoredMimeTypes() throws Exception {
    jdbc.update("UPDATE attachment_file SET mime_type='application/octet-stream' WHERE id=?",file);
    var prepared=readyFileProgram();var proposal=multipleProposal(prepared,false);var resolved=resolveFiles(prepared,proposal);
    var lease=body(pcAction(prepared,"authorize",fileAuthorization(prepared,proposal,resolved)).andExpect(status().isOk()));
    var chosen=((List<Map<String,Object>>)resolved.get("files")).stream().filter(m->((Map<?,?>)m.get("file")).get("mimeType").equals("application/octet-stream")).findFirst().orElseThrow();
    var metadata=(Map<String,Object>)chosen.get("file");String hash=(String)chosen.get("sha256");long size=((Number)metadata.get("sizeBytes")).longValue();
    var request=encodedRequest(fileRequest(prepared,proposal,resolved,lease,List.of(hash),hash),"application/octet-stream",hash,size);
    pcAction(prepared,"request-authorize",request).andExpect(status().isOk());
  }
  @Test void multipleFilesBindExactSetAndRequireEveryFileInFreshReadback() throws Exception {
    var prepared=readyFileProgram();var proposal=multipleProposal(prepared,false);var resolved=resolveFiles(prepared,proposal);var bindings=fileBindings(resolved);
    assertThat(bindings).hasSize(2);assertThat(bindings.getFirst().get("materialRef")).isEqualTo(resolved.get("materialRef"));
    assertThat(jdbc.queryForObject("SELECT material_set_json FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).doesNotContain("proof.pdf","graduation.pdf","not-returned","credential");
    var foreign=bound(prepared,proposal);foreign.put("materialRef","file:"+UUID.randomUUID());pcAction(prepared,"file",foreign).andExpect(status().isUnprocessableContent());
    var authorization=fileAuthorization(prepared,proposal,resolved);var plan=(Map<String,Object>)authorization.get("plan");plan.put("fileMaterials",List.of(bindings.getFirst()));authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_FILE_SET_CHANGED"));
    pcAction(prepared,"authorize",fileAuthorization(prepared,proposal,resolved)).andExpect(status().isOk());
    var receipt=fileReceipt(prepared,proposal,resolved);var ack=deviceBody(prepared);ack.put("receipt",receipt);receipt.put("fileMaterials",List.of(bindings.getFirst()));
    pcAction(prepared,"receipt",ack).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECEIPT_FILE_SET_CHANGED"));
    receipt.put("fileMaterials",bindings);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    var evidence=bindings.stream().map(ref->{var entry=new HashMap<>(ref);entry.put("operationId","f".repeat(64));entry.put("status","bytes_match");entry.put("verificationLevel","bytes");return entry;}).toList();
    var readback=new HashMap<String,Object>(Map.of("schemaVersion","generic-readback.v1","status","verified","freshContext",true,"writeRequests",0,"fields",List.of(),"files",List.of(evidence.getFirst())));
    var result=deviceBody(prepared);result.put("status","save_requested_unverified");result.put("receipts",List.of(receipt));result.put("submissionAuthorized",false);result.put("readback",readback);
    pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_READBACK_INCOMPLETE"));
    readback.put("files",evidence);pcAction(prepared,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.readback.files.length()").value(2)).andExpect(jsonPath("$.persisted").value(false));
  }
  @Test void multipleFileNetworkRequestsUseDisjointBoundSubsetsAndNeverOtherApprovedMaterial() throws Exception {
    var prepared=readyFileProgram();var proposal=multipleProposal(prepared,false);var resolved=resolveFiles(prepared,proposal);var bindings=fileBindings(resolved);
    var lease=body(pcAction(prepared,"authorize",fileAuthorization(prepared,proposal,resolved)).andExpect(status().isOk()));
    String first=(String)bindings.get(0).get("sourceSha256"),second=(String)bindings.get(1).get("sourceSha256");
    pcAction(prepared,"request-authorize",fileRequest(prepared,proposal,resolved,lease,List.of(first,"e".repeat(64)),"1".repeat(64))).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_FILE_SET_CHANGED"));
    pcAction(prepared,"request-authorize",fileRequest(prepared,proposal,resolved,lease,List.of(first),"2".repeat(64))).andExpect(status().isOk());
    pcAction(prepared,"request-authorize",fileRequest(prepared,proposal,resolved,lease,List.of(first),"3".repeat(64))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_FILE_ALREADY_SENT"));
    pcAction(prepared,"request-authorize",fileRequest(prepared,proposal,resolved,lease,List.of(second),"4".repeat(64))).andExpect(status().isOk());
  }
  @Test void multipleExistingFilesAreReadOnlyAndPartialOrChangedSourcesCannotBeAuthorized() throws Exception {
    var prepared=readyFileProgram();var proposal=multipleProposal(prepared,true);var resolved=resolveFiles(prepared,proposal);var bindings=fileBindings(resolved);
    pcAction(prepared,"authorize",fileAuthorization(prepared,proposal,resolved)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_FILE_REQUIRES_REVIEW"));
    var input=fileAuthorization(prepared,proposal,resolved);var plan=(Map<String,Object>)input.get("plan");plan.put("alreadyMatched",true);plan.put("existingFileHashes",List.of(bindings.getFirst().get("sourceSha256")));input.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_EXISTING_FILE_UNCONFIRMED"));
    plan.put("existingFileHashes",bindings.stream().map(b->b.get("sourceSha256")).toList());input.put("requestSha256",FormWorkspaceService.hash(plan));var lease=body(pcAction(prepared,"authorize",input).andExpect(status().isOk()));
    pcAction(prepared,"request-authorize",fileRequest(prepared,proposal,resolved,lease,List.of((String)bindings.getFirst().get("sourceSha256")),"1".repeat(64))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_READ_ONLY_MATCH"));
    var receipt=fileReceipt(prepared,proposal,resolved);var ack=deviceBody(prepared);ack.put("receipt",receipt);
    pcAction(prepared,"receipt",ack).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_READ_ONLY_RECEIPT_INVALID"));
    receipt.put("alreadyMatched",true);receipt.put("writeAttempted",false);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
  }
  @Test void multipleInvalidModelSetAndFileFormatDoNotBecomeBindings() throws Exception {
    var prepared=readyFileProgram();var proposal=multipleProposal(prepared,false);
    for(var refs:List.of(List.of("r0","r0"),List.of("r0","r8"))) {
      when(gateway.suggestMaterialSet(any())).thenReturn(Map.of("contract_version","material-set-match.v1","material_refs",refs));
      pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_MATERIAL_RESPONSE_INVALID"));
    }
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease",Integer.class)).isZero();
    var imageProposal=controlProposal(prepared,2,"upload",Map.of("ref","e0","tag","input","role","","type","file","name","사진","multiple",true,"accept",List.of("image/*"),"valuePresent",false));
    when(gateway.suggestMaterialSet(any())).thenReturn(Map.of("contract_version","material-set-match.v1","material_refs",List.of("r0","r1")));
    pcAction(prepared,"resolve",bound(prepared,imageProposal)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_FILE_TYPE_MISMATCH"));
    proposal=controlProposal(prepared,3,"upload",Map.of("ref","e0","tag","input","role","","type","file","name","증명서","multiple",true,"accept",List.of(".pdf"),"valuePresent",false));
    var resolved=resolveFiles(prepared,proposal);jdbc.update("UPDATE career_material SET revision=revision+1 WHERE id=?",material);
    pcAction(prepared,"authorize",fileAuthorization(prepared,proposal,resolved)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
  }
  Map<String,Object> requestRecheck(Prepared prepared) throws Exception {
    return body(mvc.perform(post("/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-rechecks").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON)
        .content(json.writeValueAsBytes(Map.of("id",UUID.randomUUID().toString(),"expectedOwnerId","1")))).andExpect(status().isOk()));
  }
  Map<String,Object> claimRecheck() throws Exception {return (Map<String,Object>)body(agent(device,"action-rechecks/claim",Map.of()).andExpect(status().isOk())).get("recheck");}
  Map<String,Object> recheckResult(Map<String,Object> claim,boolean file,Map<String,Object> material,String status) {
    var entry=new HashMap<String,Object>(Map.of("operationId","f".repeat(64),"materialRef",material.get("materialRef"),"sourceSha256",material.get("sha256"),"status",status));if(file)entry.put("verificationLevel","display_match".equals(status)?"display":"bytes");
    var readback=Map.of("schemaVersion","generic-readback.v1","status","display_match".equals(status)?"partial":"verified","freshContext",true,"writeRequests",0,"fields",file?List.of():List.of(entry),"files",file?List.of(entry):List.of());
    return new HashMap<>(Map.of("leaseToken",claim.get("leaseToken"),"snapshotHash",claim.get("snapshotHash"),"readback",readback,"writeAttempted",false,"submissionAuthorized",false));
  }
  @Test void recheckAfterExpiredWritePermissionCorrectsDisplayAndPreservesOriginalLease() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isOk());
    jobs.cancel(1,(String)prepared.job.get("id"),"1");jdbc.update("UPDATE automation_action_program SET expires_at=? WHERE id=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(5)),prepared.program.get("id"));
    var before=jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"));
    var requested=requestRecheck(prepared);var claimed=claimRecheck();assertThat(claimed.get("id")).isEqualTo(requested.get("id"));assertThat(claimed.get("readOnly")).isEqualTo(true);assertThat(claimed).doesNotContainKeys("inputAuthorized","approval","materials");
    var result=recheckResult(claimed,false,material,"exact_match");var path="action-rechecks/"+claimed.get("id")+"/result";
    var first=body(agent(device,path,result).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("readback_verified")));
    jdbc.update("UPDATE automation_action_recheck SET expires_at=? WHERE id=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),claimed.get("id"));
    assertThat(body(agent(device,path,result).andExpect(status().isOk())).get("result")).isEqualTo(first.get("result"));
    mvc.perform(get("/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-program").with(owner(1))).andExpect(status().isOk())
        .andExpect(jsonPath("$.state").value("expired")).andExpect(jsonPath("$.recheck.state").value("readback_verified")).andExpect(jsonPath("$.recheck.result.wholeFormComplete").value(false));
    assertThat(jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"))).isEqualTo(before);
    assertThat(jobs.get(1,(String)prepared.job.get("id")).get("state")).isEqualTo("needs_review");
    pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isConflict());
  }
  @Test void recheckDisplayOnlyFilesRemainUnconfirmedAndForeignDeviceCannotRecord() throws Exception {
    var prepared=readyProgram();var proposal=controlProposal(prepared,1,"upload",Map.of("ref","e0","tag","input","role","","type","file","name","성적증명서","valuePresent",false));
    var material=resolve(prepared,proposal);var auth=authorization(prepared,proposal,material);var plan=(Map<String,Object>)auth.get("plan");plan.put("operation","upload");auth.put("requestSha256",FormWorkspaceService.hash(plan));pcAction(prepared,"authorize",auth).andExpect(status().isOk());jobs.cancel(1,(String)prepared.job.get("id"),"1");
    requestRecheck(prepared);var claimed=claimRecheck();var result=recheckResult(claimed,true,material,"display_match");
    var other=pc.begin("다른 PC","other");pc.approve(1,(String)other.get("connectionCode"));agent(other,"action-rechecks/"+claimed.get("id")+"/result",result).andExpect(status().isForbidden());
    result.put("writeAttempted",true);agent(device,"action-rechecks/"+claimed.get("id")+"/result",result).andExpect(status().isUnprocessableContent());result.put("writeAttempted",false);
    agent(device,"action-rechecks/"+claimed.get("id")+"/result",result).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("needs_review")).andExpect(jsonPath("$.result.fieldsVerified").value(0));
  }
  @Test void recheckRejectsChangedSnapshotAndUserCancellationStopsReadLease() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isOk());jobs.cancel(1,(String)prepared.job.get("id"),"1");
    requestRecheck(prepared);var claimed=claimRecheck();String path="action-rechecks/"+claimed.get("id");
    String nextJob=UUID.randomUUID().toString();jobs.create(1,new InputJobInput.Create(UUID.fromString(nextJob),"1",UUID.fromString((String)device.get("deviceId")),"p","j"));
    agent(device,path+"/check",Map.of("leaseToken",claimed.get("leaseToken"))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECHECK_BUSY"));jobs.cancel(1,nextJob,"1");
    jdbc.update("UPDATE automation_action_lease SET result_hash=? WHERE program_id=?","d".repeat(64),prepared.program.get("id"));
    agent(device,path+"/check",Map.of("leaseToken",claimed.get("leaseToken"))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECHECK_SOURCE_CHANGED"));
    mvc.perform(delete("/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-rechecks/"+claimed.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isOk()).andExpect(jsonPath("$.state").value("cancelled"));
    agent(device,path+"/check",Map.of("leaseToken",claimed.get("leaseToken"))).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECHECK_INACTIVE"));
  }
  @Test void nativeSelectRequiresVisibleExactOptionWhileComboboxKeepsScopedOriginalForPcSelection() throws Exception {
    var prepared=readyEducationProgram("school","합성 검증대학교");
    var nativeProposal=controlProposal(prepared,1,"select",Map.of("ref","e0","tag","select","role","combobox","name","학교","options",List.of()));
    when(gateway.suggestMaterials(any())).thenReturn(Map.of("contract_version","material-match.v1","suggestions",List.of(Map.of("field_ref","q0","material_ref","r0"))));
    pcAction(prepared,"resolve",bound(prepared,nativeProposal)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_OPTION_REQUIRES_REVIEW"));
    var combo=controlProposal(prepared,2,"select",Map.of("ref","e0","tag","input","role","combobox","name","학교 검색","valuePresent",false,"options",List.of()));
    var original=resolve(prepared,combo);assertThat(original.get("text")).isEqualTo("합성 검증대학교");
    var authorization=authorization(prepared,combo,original);((Map<String,Object>)authorization.get("plan")).put("operation","select");authorization.put("requestSha256",FormWorkspaceService.hash(authorization.get("plan")));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk()).andExpect(jsonPath("$.requests").isEmpty());
    assertThat(jdbc.queryForObject("SELECT action_name FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("select");
  }
  @Test void comboboxExistingDifferentValueIsNotOverwritten() throws Exception {
    var prepared=readyEducationProgram("school","합성 검증대학교");
    var proposal=controlProposal(prepared,1,"select",Map.of("ref","e0","tag","input","role","combobox","name","학교 검색","valuePresent",true,"stateSha256","a".repeat(64)));
    when(gateway.suggestMaterials(any())).thenReturn(Map.of("contract_version","material-match.v1","suggestions",List.of(Map.of("field_ref","q0","material_ref","r0"))));
    pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EXISTING_VALUE_CONFLICT"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease",Integer.class)).isZero();
  }
  @Test void ariaRadioClickRequiresTheApprovedProfileSelection() throws Exception {
    var prepared=readyEducationProgram("degree","석사");
    var proposal=controlProposal(prepared,1,"click",Map.of("ref","e0","tag","button","role","radio","name","석사","checked",false,"valuePresent",false));
    var original=resolve(prepared,proposal);assertThat(original.get("text")).isEqualTo("석사");
    var authorization=authorization(prepared,proposal,original);((Map<String,Object>)authorization.get("plan")).put("operation","check");authorization.put("requestSha256",FormWorkspaceService.hash(authorization.get("plan")));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT action_name FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("check");
  }
  @Test void programApprovalIsAtomicWithJobAndStoresOnlyReferences() throws Exception {
    String job=UUID.randomUUID().toString();var input=programInput();var first=body(approveProgram(job,input).andExpect(status().isOk()));
    assertThat(body(approveProgram(job,input).andExpect(status().isOk()))).isEqualTo(first);
    assertThat(jdbc.queryForObject("SELECT selection_json FROM automation_action_program WHERE job_id=?",String.class,job)).doesNotContain("한글","storage_key","credential");
    assertThat(jobs.claim((String)device.get("deviceId"),(String)device.get("credential")).get("job")).isNull();
    var claimed=(Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential"),true).get("job");
    assertThat(claimed.get("executionMode")).isEqualTo("generic-action.v1");
    assertThat(((Map<?,?>)claimed.get("actionProgram")).get("id")).isEqualTo(first.get("id"));
    var prepared=new Prepared(claimed,first);
    assertThat(body(pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isOk())))
        .containsAllEntriesOf(first).hasSize(first.size()+1).containsKey("approvedMaterials");
    jdbc.update("UPDATE automation_input_job SET state='applying' WHERE id=?",job);
    assertThat(body(approveProgram(job,input).andExpect(status().isOk()))).isEqualTo(first);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_program WHERE job_id=?",Integer.class,job)).isEqualTo(1);
  }
  @Test void programApprovalNeedsWebCsrfAndCorrectMaterialScope() throws Exception {
    String job=UUID.randomUUID().toString();var input=programInput();
    mvc.perform(post("/api/v1/automation-input/jobs/"+job+"/action-program").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isForbidden());
    var invalid=new HashMap<>(input);invalid.put("previewHash","f".repeat(64));approveProgram(job,invalid).andExpect(status().isConflict());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_job WHERE id=?",Integer.class,job)).isZero();
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_program WHERE job_id=?",Integer.class,job)).isZero();
  }
  @Test void programProvidesApprovedInventoryBeforeAnyObservationOrInference() throws Exception {
    var prepared=readyProgram();
    var response=body(pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isOk())
        .andExpect(jsonPath("$.approvedMaterials.length()").value(2)));
    var inventory=(List<Map<String,Object>>)response.get("approvedMaterials");
    assertThat(inventory).allSatisfy(item->assertThat(item).containsKeys("materialRef","kind","sha256")
        .doesNotContainKeys("text","value","file","path","storageKey","filename"));
    assertThat(inventory.stream().filter(item->"file".equals(item.get("kind"))).count()).isEqualTo(1);
    verify(gateway,never()).suggestAction(any(),anyString());verify(gateway,never()).suggestMaterials(any());
    var completion=new LinkedHashMap<String,Object>();completion.put("schemaVersion","generic-completion.v1");
    completion.put("blocked",true);completion.put("approvedFileCount",1);
    for(String key:List.of("missingRequired","mismatchedApproved","pendingUploads","unresolvedFiles"))completion.put(key,List.of());
    var result=deviceBody(prepared);result.put("status","needs_review");result.put("receipts",List.of());
    result.put("submissionAuthorized",false);result.put("errorCode","PC_INPUT_FORM_NOT_READY");result.put("completion",completion);
    pcAction(prepared,"result",result).andExpect(status().isOk())
        .andExpect(jsonPath("$.completion.approvedFileCount").value(1)).andExpect(jsonPath("$.persisted").value(false));
  }
  @Test void programInventoryRejectsSourceRevisionChangedBeforeObservation() throws Exception {
    var prepared=readyProgram();jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);
    pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isConflict());
    verify(gateway,never()).suggestAction(any(),anyString());
  }
  @Test void programActionModelReceivesApprovedDescriptionsWithoutOriginalsOrIdentifiers() throws Exception {
    var prepared=readyProgram();
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{
      Map<String,Object> payload=call.getArgument(0);String text=json.writeValueAsString(payload);
      assertThat(payload.get("schema_version")).isEqualTo("web-action.model-observation.v3");
      assertThat(text).contains("합성회사","직무","질문","성적증명서","TRANSCRIPT","application/pdf","r0","r1")
          .doesNotContain("한글","원문","proof.pdf","storage_key",document,answer,material,file,"credential","leaseToken");
      assertThat(payload.get("execution_state")).isEqualTo(Map.of("save_status","requested","readback_status","not_checked"));
      return new FormWorkspaceGateway.ActionSuggestion(Map.of("action","fill","element_ref","e0"),"synthetic");
    });
    var request=proposalInput(prepared,1);request.put("goal","선택 자료 입력");request.put("executionState",Map.of("saveStatus","requested","readbackStatus","not_checked"));
    pcAction(prepared,"suggest",request).andExpect(status().isOk()).andExpect(jsonPath("$.approvedMaterials.length()").value(2))
        .andExpect(jsonPath("$.target.company").value("합성회사")).andExpect(jsonPath("$.inputAuthorized").value(false));
  }
  @Test void programActionDiscardsInferenceWhenApprovedSourceChangesDuringModelCall() throws Exception {
    var prepared=readyProgram();
    when(gateway.suggestAction(any(),anyString())).thenAnswer(call->{
      jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);
      return new FormWorkspaceGateway.ActionSuggestion(Map.of("action","fill","element_ref","e0"),"synthetic");
    });
    pcAction(prepared,"suggest",proposalInput(prepared,1)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
  }
  @Test void programNeedsRecentAuthenticatedCapabilityAndOldAppCannotClaimIt() throws Exception {
    String path="/api/v1/pc-question-agent/devices/"+device.get("deviceId");String job=UUID.randomUUID().toString();var input=programInput();
    pc.status((String)device.get("deviceId"),(String)device.get("credential"));
    assertThat(pc.list(1).getFirst().get("capabilities")).isEqualTo(List.of());
    approveProgram(job,input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_DEVICE_UPGRADE_REQUIRED"));
    mvc.perform(get(path).header("X-Jobis-Capabilities","generic-action.v1")).andExpect(status().isUnauthorized());
    assertThat(pc.list(1).getFirst().get("capabilities")).isEqualTo(List.of());
    mvc.perform(get(path).header("Authorization","Bearer "+device.get("credential")).header("X-Jobis-Capabilities","generic-action.v1")).andExpect(status().isOk());
    assertThat(pc.list(1).getFirst().get("capabilities")).isEqualTo(List.of("generic-action.v1"));
    jdbc.update("UPDATE pc_question_device SET generic_action_seen_at=? WHERE device_id=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(121)),device.get("deviceId"));
    assertThat(pc.list(1).getFirst().get("capabilities")).isEqualTo(List.of());
    pc.status((String)device.get("deviceId"),(String)device.get("credential"),true);
    approveProgram(job,input).andExpect(status().isOk());
    agent(device,"jobs/claim",Map.of()).andExpect(status().isOk()).andExpect(jsonPath("$.job").isEmpty());
    mvc.perform(post(path+"/input/jobs/claim").header("Authorization","Bearer "+device.get("credential")).header("X-Jobis-Capabilities","generic-action.v1"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.job.executionMode").value("generic-action.v1"));
  }
  @Test void receiptSurvivesCatalogOutageAfterTheInputWasIssued() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isOk());
    var receipt=baseReceipt(prepared,proposal,material,"fill");receipt.put("network",Map.of("writeRequests",0));
    var ack=deviceBody(prepared);ack.put("receipt",receipt);
    when(gateway.materialTarget("p","j")).thenThrow(new FormWorkspaceService.Failure(503,"POSTING_CATALOG_UNAVAILABLE"));
    pcAction(prepared,"receipt",ack).andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(true));
  }
  @Test void lateReceiptRecordsEvidenceWithoutReopeningTheStoppedJob() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    jdbc.update("UPDATE automation_input_job SET state='needs_review',lease_until=? WHERE id=?",
        java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),prepared.job.get("id"));
    var receipt=baseReceipt(prepared,proposal,material,"fill");receipt.put("network",Map.of("writeRequests",0));
    var ack=deviceBody(prepared);ack.put("receipt",receipt);
    pcAction(prepared,"receipt",ack).andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(true))
        .andExpect(jsonPath("$.persisted").value(false)).andExpect(jsonPath("$.submissionAuthorized").value(false));
    assertThat(jdbc.queryForObject("SELECT state FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id"))).isEqualTo("needs_review");
    pcAction(prepared,"authorize",authorization).andExpect(status().isConflict());
    receipt.put("sourceSha256","0".repeat(64));pcAction(prepared,"receipt",ack).andExpect(status().isConflict());
  }
  @Test void programResolvesExactOriginalAndIssuesEachActionOnlyOnceWithReceiptAck() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    assertThat(material.get("text")).isEqualTo("  한글\r\n원문 😀  ");assertThat(material.get("approved")).isEqualTo(true);
    var authorize=authorization(prepared,proposal,material);
    pcAction(prepared,"authorize",authorize).andExpect(status().isOk()).andExpect(jsonPath("$.requests").isEmpty());
    pcAction(prepared,"authorize",authorize).andExpect(status().isConflict());
    // 원문 재확인은 issued 상태에서도 가능하지만 실행권을 재발급하지 않는다.
    assertThat(resolve(prepared,proposal).get("sha256")).isEqualTo(material.get("sha256"));
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","fill");receipt.put("verified",true);receipt.put("status","input_verified");receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);
    var first=body(pcAction(prepared,"receipt",ack).andExpect(status().isOk()));
    assertThat(first.get("receiptSha256")).isEqualTo(FormWorkspaceService.hash(receipt));
    assertThat(body(pcAction(prepared,"receipt",ack).andExpect(status().isOk()))).isEqualTo(first);
    receipt.put("status","changed");pcAction(prepared,"receipt",ack).andExpect(status().isConflict());
    pcAction(prepared,"authorize",authorize).andExpect(status().isConflict());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    receipt.put("status","input_verified");
    var readback=new LinkedHashMap<String,Object>();readback.put("schemaVersion","generic-readback.v1");readback.put("status","verified");
    readback.put("freshContext",true);readback.put("writeRequests",0);readback.put("files",List.of());
    var field=new LinkedHashMap<String,Object>();field.put("operationId","f".repeat(64));field.put("materialRef",material.get("materialRef"));field.put("sourceSha256",material.get("sha256"));field.put("status","missing");
    readback.put("fields",List.of(field));var result=deviceBody(prepared);result.put("status","save_requested_unverified");result.put("receipts",List.of(receipt));result.put("submissionAuthorized",false);result.put("readback",readback);
    pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_READBACK_INCOMPLETE"));
    field.put("status","exact_match");field.put("sourceSha256","0".repeat(64));pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent());
    field.put("sourceSha256",material.get("sha256"));
    result.put("receipts",List.of(receipt,receipt));pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECEIPT_DUPLICATE"));
    result.put("receipts",List.of(receipt));
    var recorded=body(pcAction(prepared,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.readback.status").value("verified"))
        .andExpect(jsonPath("$.persisted").value(false)).andExpect(jsonPath("$.receipts[0].verified").value(true)));
    assertThat(json.writeValueAsString(recorded)).doesNotContain("한글","credential","leaseToken");
    assertThat(body(pcAction(prepared,"result",result).andExpect(status().isOk()))).isEqualTo(recorded);
    jdbc.update("UPDATE automation_input_job SET lease_until=? WHERE id=?",java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),prepared.job.get("id"));
    assertThat(body(pcAction(prepared,"result",result).andExpect(status().isOk()))).isEqualTo(recorded);
    assertThat(body(pcAction(prepared,"receipt",ack).andExpect(status().isOk()))).isEqualTo(first);
    result.put("status","needs_review");pcAction(prepared,"result",result).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESULT_CONFLICT"));
    result.put("status","save_requested_unverified");result.put("leaseToken","0".repeat(64));
    pcAction(prepared,"result",result).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_JOB_LEASE_INVALID"));
    var stopped=jobs.get(1,(String)prepared.job.get("id"));assertThat(stopped.get("state")).isEqualTo("needs_review");
    assertThat(stopped.get("executionMode")).isEqualTo("generic-action.v1");
    assertThat(((Map<?,?>)stopped.get("result")).get("readback")).isNotNull();
  }
  @Test void programChangedMaterialRevocationAndWrongSourcePreventAuthorization() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);
    ((Map<String,Object>)authorization.get("plan")).put("sourceSha256","e".repeat(64));
    authorization.put("requestSha256",FormWorkspaceService.hash(authorization.get("plan")));
    pcAction(prepared,"authorize",authorization).andExpect(status().isConflict());
    jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);
    pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isConflict());
    mvc.perform(delete("/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-program?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isNoContent());
    pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isConflict());
    var cancelled=jobs.get(1,(String)prepared.job.get("id"));assertThat(cancelled.get("state")).isEqualTo("cancelled");
    assertThat(cancelled.get("executionMode")).isEqualTo("generic-action.v1");
    assertThat(jobs.claim((String)device.get("deviceId"),(String)device.get("credential")).get("job")).isNull();
    mvc.perform(delete("/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-program?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isNoContent());
  }
  @Test void programCancelAfterIssuedActionKeepsPartialInputUncertaintyAndFreesDevice() throws Exception {
    var prepared=readyProgram();var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    pcAction(prepared,"authorize",authorization(prepared,proposal,material)).andExpect(status().isOk());
    mvc.perform(delete("/api/v1/automation-input/jobs/"+prepared.job.get("id")+"/action-program?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isNoContent());
    var stopped=jobs.get(1,(String)prepared.job.get("id"));assertThat(stopped.get("state")).isEqualTo("needs_review");
    assertThat(stopped.get("executionMode")).isEqualTo("generic-action.v1");
    approveProgram(UUID.randomUUID().toString(),programInput()).andExpect(status().isOk());
  }
  @Test void savedShortAnswerCanSelectNativeOptionAndAcknowledge() throws Exception {
    shortAnswerSelection("select",false);
  }
  @Test void savedShortAnswerCanSelectAriaOptionAndAcknowledge() throws Exception {
    shortAnswerSelection("button",false);
  }
  @Test void savedShortAnswerCannotOverwriteAnotherSelectedOption() throws Exception {
    shortAnswerSelection("select",true);
  }
  void shortAnswerSelection(String tag,boolean existingConflict) throws Exception {
    jdbc.update("UPDATE cover_letter SET items_enc=? WHERE id=?",cipher.encrypt(json.writeValueAsString(List.of(
        Map.of("id",answer,"question","지원 분야","answer","시험 직무","maxLength",100)))),document);
    var prepared=readyProgram();var element=new LinkedHashMap<String,Object>();
    element.put("ref","e0");element.put("tag",tag);element.put("role","combobox");element.put("name","지원 분야");
    element.put("options",List.of("시험 직무","다른 직무"));element.put("valuePresent",existingConflict);
    if(existingConflict)element.put("selected",List.of("다른 직무"));
    var proposal=controlProposal(prepared,1,"select",element);
    if(existingConflict){
      when(gateway.suggestMaterials(any())).thenReturn(Map.of("contract_version","material-match.v1","model_ref","synthetic",
          "suggestions",List.of(Map.of("field_ref","q0","material_ref","r0"))));
      pcAction(prepared,"resolve",bound(prepared,proposal)).andExpect(status().isConflict())
          .andExpect(jsonPath("$.code").value("WEB_ACTION_EXISTING_VALUE_CONFLICT"));return;
    }
    var material=resolve(prepared,proposal);assertThat(material.get("kind")).isEqualTo("answer");
    assertThat(material.get("text")).isEqualTo("시험 직무");
    var authorization=authorization(prepared,proposal,material);var plan=(Map<String,Object>)authorization.get("plan");
    plan.put("operation","select");authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","select");receipt.put("verified",true);receipt.put("status","input_verified");receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
  }
  record ConditionalResult(Prepared prepared,Map<String,Object> result,Map<String,Object> coverage,Map<String,Object> inactive) {}
  ConditionalResult conditionalCoverage(boolean hidden) throws Exception {
    var prepared=readyEducationProgram("graduationStatus","졸업");
    var proposal=controlProposal(prepared,1,"select",Map.of("ref","e0","tag","select","role","combobox","name","졸업 상태","options",List.of("졸업","재학"),"valuePresent",false));
    var material=resolve(prepared,proposal);var authorization=authorization(prepared,proposal,material);
    ((Map<String,Object>)authorization.get("plan")).put("operation","select");authorization.put("requestSha256",FormWorkspaceService.hash(authorization.get("plan")));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","select");receipt.put("verified",true);receipt.put("status","input_verified");receipt.put("network",Map.of("writeRequests",0));receipt.put("submissionAuthorized",false);
    receipt.put("afterStateSha256","4".repeat(64));receipt.put("conditionalEffects",List.of(Map.of("fieldKey","3".repeat(64),"relation","aria-controls","stateSha256","5".repeat(64),"hidden",hidden,"disabled",false,"required",false)));
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    var trigger=new LinkedHashMap<String,Object>();trigger.put("fieldKey","1".repeat(64));trigger.put("pageKey","2".repeat(64));trigger.put("elementRef","e0");trigger.put("label","졸업 상태");
    trigger.put("kind","field");trigger.put("required",true);trigger.put("status","confirmed");trigger.put("operationId","f".repeat(64));trigger.put("materialRef",material.get("materialRef"));
    var inactive=new LinkedHashMap<String,Object>();inactive.put("fieldKey","3".repeat(64));inactive.put("pageKey","2".repeat(64));inactive.put("elementRef","e1");inactive.put("label","재학 예정일");
    inactive.put("kind","field");inactive.put("required",false);inactive.put("status","inactive");inactive.put("triggerOperationId","f".repeat(64));inactive.put("conditionFieldKey","1".repeat(64));
    inactive.put("conditionStateSha256","4".repeat(64));inactive.put("conditionRelation","aria-controls");inactive.put("conditionTargetStateSha256","5".repeat(64));
    var coverage=new LinkedHashMap<String,Object>();coverage.put("schemaVersion","generic-coverage.v1");coverage.put("pagesObserved",1);coverage.put("observedFields",2);coverage.put("confirmedFields",1);
    for(String key:List.of("unprocessedFields","ambiguousFields","unavailableFields","existingUnverifiedFields"))coverage.put(key,0);
    coverage.put("inactiveFields",1);coverage.put("overflow",false);coverage.put("wholeFormComplete",false);coverage.put("items",List.of(trigger,inactive));
    var completion=new LinkedHashMap<String,Object>();completion.put("schemaVersion","generic-completion.v1");completion.put("blocked",false);completion.put("approvedFileCount",0);
    for(String key:List.of("missingRequired","mismatchedApproved","pendingUploads","unresolvedFiles"))completion.put(key,List.of());completion.put("coverage",coverage);
    var result=deviceBody(prepared);result.put("status","model_stopped_unverified");result.put("receipts",List.of(receipt));result.put("submissionAuthorized",false);result.put("completion",completion);
    return new ConditionalResult(prepared,result,coverage,inactive);
  }
  @Test void inactiveCoverageRequiresExactConditionAckAndRemainsSeparateFromConfirmedInput() throws Exception {
    var test=conditionalCoverage(true);var prepared=test.prepared();var inactive=test.inactive();
    inactive.put("conditionStateSha256","8".repeat(64));pcAction(prepared,"result",test.result()).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_CONDITION_ACK_CHANGED"));inactive.put("conditionStateSha256","4".repeat(64));
    inactive.put("conditionFieldKey","9".repeat(64));pcAction(prepared,"result",test.result()).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_CONDITION_TRIGGER_CHANGED"));inactive.put("conditionFieldKey","1".repeat(64));
    inactive.put("required",true);pcAction(prepared,"result",test.result()).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_CONDITION_EVIDENCE_REQUIRED"));inactive.put("required",false);
    inactive.put("conditionTargetStateSha256","6".repeat(64));pcAction(prepared,"result",test.result()).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_CONDITION_EFFECT_CHANGED"));inactive.put("conditionTargetStateSha256","5".repeat(64));
    jdbc.update("UPDATE automation_action_lease SET action_name='fill' WHERE program_id=?",prepared.program.get("id"));
    pcAction(prepared,"result",test.result()).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_CONDITION_TRIGGER_CHANGED"));
    jdbc.update("UPDATE automation_action_lease SET action_name='select' WHERE program_id=?",prepared.program.get("id"));
    pcAction(prepared,"result",test.result()).andExpect(status().isOk()).andExpect(jsonPath("$.completion.coverage.inactiveFields").value(1))
        .andExpect(jsonPath("$.completion.coverage.confirmedFields").value(1)).andExpect(jsonPath("$.completion.coverage.wholeFormComplete").value(false)).andExpect(jsonPath("$.persisted").value(false));
  }
  @Test void requiredReleaseWithoutHiddenOrDisabledDoesNotMakeAFieldInactive() throws Exception {
    var test=conditionalCoverage(false);
    pcAction(test.prepared(),"result",test.result()).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_CONDITION_EFFECT_CHANGED"));
  }
  @Test void programCoveragePreservesOptionalAndEarlierFieldsAndRejectsForgedConfirmation() throws Exception {
    var prepared=readyProgram();var item=new LinkedHashMap<String,Object>();item.put("fieldKey","1".repeat(64));item.put("pageKey","2".repeat(64));
    item.put("elementRef","e7");item.put("label","대학원 전공");item.put("kind","field");item.put("required",false);item.put("status","unprocessed");
    var coverage=new LinkedHashMap<String,Object>();coverage.put("schemaVersion","generic-coverage.v1");coverage.put("pagesObserved",1);coverage.put("observedFields",1);
    coverage.put("confirmedFields",0);coverage.put("unprocessedFields",1);coverage.put("ambiguousFields",0);coverage.put("unavailableFields",0);coverage.put("existingUnverifiedFields",0);
    coverage.put("overflow",false);coverage.put("wholeFormComplete",false);coverage.put("items",List.of(item));
    var completion=new LinkedHashMap<String,Object>();completion.put("schemaVersion","generic-completion.v1");completion.put("blocked",false);completion.put("approvedFileCount",1);
    for(String key:List.of("missingRequired","mismatchedApproved","pendingUploads","unresolvedFiles"))completion.put(key,List.of());completion.put("coverage",coverage);
    var result=deviceBody(prepared);result.put("status","model_stopped_unverified");result.put("receipts",List.of());result.put("submissionAuthorized",false);result.put("completion",completion);result.put("errorCode","PC_GENERIC_UNPROCESSED_FIELDS");
    coverage.put("wholeFormComplete",true);pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent());coverage.put("wholeFormComplete",false);
    coverage.put("unprocessedFields",0);pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_COVERAGE_INVALID"));
    coverage.put("confirmedFields",1);item.put("status","confirmed");pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_COVERAGE_EVIDENCE_REQUIRED"));
    coverage.put("confirmedFields",0);coverage.put("unprocessedFields",1);item.put("status","unprocessed");
    pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_COMPLETION_INVALID"));
    completion.put("blocked",true);
    pcAction(prepared,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.completion.coverage.unprocessedFields").value(1)).andExpect(jsonPath("$.completion.coverage.wholeFormComplete").value(false));
    assertThat(jdbc.queryForObject("SELECT error_code FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id"))).isEqualTo("PC_GENERIC_UNPROCESSED_FIELDS");
  }
  @Test void userFilledFieldsAreCountedInCoverage() throws Exception {
    // 다람쥐 말풍선으로 사용자가 직접 채운 칸(user_filled)도 칸 상태 합계에 들어가야 결과 보고가 거절되지 않는다(2026-11-13 윈스).
    var prepared=readyProgram();var item=new LinkedHashMap<String,Object>();item.put("fieldKey","3".repeat(64));item.put("pageKey","4".repeat(64));
    item.put("elementRef","e9");item.put("label","지원분야");item.put("kind","field");item.put("required",true);item.put("status","user_filled");
    var coverage=new LinkedHashMap<String,Object>();coverage.put("schemaVersion","generic-coverage.v1");coverage.put("pagesObserved",1);coverage.put("observedFields",1);
    for(String key:List.of("confirmedFields","unprocessedFields","ambiguousFields","unavailableFields","existingUnverifiedFields"))coverage.put(key,0);
    coverage.put("overflow",false);coverage.put("wholeFormComplete",false);coverage.put("items",List.of(item));
    var completion=new LinkedHashMap<String,Object>();completion.put("schemaVersion","generic-completion.v1");completion.put("blocked",true);completion.put("approvedFileCount",1);
    for(String key:List.of("missingRequired","mismatchedApproved","pendingUploads","unresolvedFiles"))completion.put(key,List.of());completion.put("coverage",coverage);
    var result=deviceBody(prepared);result.put("status","model_stopped_unverified");result.put("receipts",List.of());result.put("submissionAuthorized",false);result.put("completion",completion);result.put("errorCode","PC_GENERIC_UNPROCESSED_FIELDS");
    pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_COVERAGE_INVALID"));
    coverage.put("userFilledFields",1);
    pcAction(prepared,"result",result).andExpect(status().isOk());
  }
  @Test void resultKeepsAllBoundedKoreanFieldDetailsWithoutRelaxingOtherActionBodies() throws Exception {
    var prepared=readyProgram();var items=new ArrayList<Map<String,Object>>();var missing=new ArrayList<Map<String,Object>>();
    for(int i=0;i<256;i++) {
      var item=new LinkedHashMap<String,Object>();item.put("fieldKey",String.format("%064x",i));item.put("pageKey","b".repeat(64));item.put("elementRef","e"+i);
      item.put("label","학".repeat(160));item.put("kind","field");item.put("required",true);item.put("status","unprocessed");items.add(item);
      missing.add(Map.of("elementRef","e"+i,"label","학".repeat(160),"kind","field"));
    }
    var coverage=new LinkedHashMap<String,Object>();coverage.put("schemaVersion","generic-coverage.v1");coverage.put("pagesObserved",1);coverage.put("observedFields",256);
    coverage.put("confirmedFields",0);coverage.put("unprocessedFields",256);coverage.put("ambiguousFields",0);coverage.put("unavailableFields",0);coverage.put("existingUnverifiedFields",0);
    coverage.put("overflow",false);coverage.put("wholeFormComplete",false);coverage.put("items",items);
    var completion=new LinkedHashMap<String,Object>();completion.put("schemaVersion","generic-completion.v1");completion.put("blocked",true);completion.put("approvedFileCount",1);completion.put("missingRequired",missing);
    for(String key:List.of("mismatchedApproved","pendingUploads","unresolvedFiles"))completion.put(key,List.of());completion.put("coverage",coverage);
    var result=deviceBody(prepared);result.put("status","needs_review");result.put("receipts",List.of());result.put("submissionAuthorized",false);result.put("completion",completion);
    assertThat(json.writeValueAsBytes(result).length).isGreaterThan(200000).isLessThan(2*1024*1024);
    pcAction(prepared,"authorize",result).andExpect(status().isContentTooLarge());
    pcAction(prepared,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.completion.coverage.items.length()").value(256));
    result.put("padding","a".repeat(2*1024*1024));pcAction(prepared,"result",result).andExpect(status().isContentTooLarge());
  }
  @Test void programStoresIncompleteCoverageWithoutClaimingSavedAndRejectsWrongInventoryCount() throws Exception {
    var prepared=readyProgram();var completion=new LinkedHashMap<String,Object>();completion.put("schemaVersion","generic-completion.v1");
    completion.put("blocked",false);completion.put("approvedFileCount",1);completion.put("missingRequired",List.of(Map.of("elementRef","e7","label","학력","kind","field")));
    completion.put("mismatchedApproved",List.of());completion.put("pendingUploads",List.of());completion.put("unresolvedFiles",List.of(Map.of("elementRef","e8","label","증빙","required",false,"approvedCandidateCount",1,"reason","approved_material_not_matched")));
    var result=deviceBody(prepared);result.put("status","needs_review");result.put("receipts",List.of());result.put("submissionAuthorized",false);result.put("completion",completion);
    pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_COMPLETION_INVALID"));
    completion.put("blocked",true);completion.put("approvedFileCount",0);
    pcAction(prepared,"result",result).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_COMPLETION_CHANGED"));
    completion.put("approvedFileCount",1);
    pcAction(prepared,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.completion.blocked").value(true)).andExpect(jsonPath("$.persisted").value(false));
    var stored=(Map<?,?>)jobs.get(1,(String)prepared.job.get("id")).get("result");
    assertThat(((Map<?,?>)stored.get("completion")).get("missingRequired")).isEqualTo(completion.get("missingRequired"));
  }
  Prepared readyFairyProgram() throws Exception {
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl","https://kimm.fairy.im/application/application-forms/42?page=3","title","합성 프로토콜","positionName","시험"));
    return readyProgram();
  }
  Map<String,Object> fairyProposal(Prepared prepared,String action,Map<String,Object> element) throws Exception {
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action",action,"element_ref","e0"),"synthetic"));
    var observed=new LinkedHashMap<>(element);observed.putIfAbsent("role","");
    var request=proposalInput(prepared,1);request.put("pageOrigin","https://kimm.fairy.im");request.put("elements",List.of(observed));
    return body(pcAction(prepared,"suggest",request).andExpect(status().isOk()));
  }
  Map<String,Object> fairyLease(Prepared prepared,Map<String,Object> proposal,Map<String,Object> material,String operation) throws Exception {
    var input=authorization(prepared,proposal,material);var plan=(Map<String,Object>)input.get("plan");
    plan.put("origin","https://kimm.fairy.im");plan.put("pageUrl","https://kimm.fairy.im/application/application-forms/42?page=3");plan.put("operation",operation);
    input.put("requestSha256",FormWorkspaceService.hash(plan));return body(pcAction(prepared,"authorize",input).andExpect(status().isOk()));
  }
  Map<String,Object> fairyProtocol(String stage) {
    return new LinkedHashMap<>(Map.of("adapter","fairy-step.v1","stage",stage,"pageUrl","https://kimm.fairy.im/application/application-forms/42?page=3","fieldBindingSha256","d".repeat(64)));
  }
  Map<String,Object> proofInput(Map<String,Object> source,String method,String url,String type,String digest,long size,Map<String,Object> protocol) {
    var changed=new HashMap<>(source);var request=new LinkedHashMap<>((Map<String,Object>)source.get("request"));
    request.put("method",method);request.put("url",url);request.put("contentType",type);request.put("bodySha256",digest);request.put("sizeBytes",size);
    var proof=new LinkedHashMap<>((Map<String,Object>)source.get("proof"));proof.remove("proofSha256");
    if(protocol==null)proof.remove("protocol");else proof.put("protocol",protocol);
    proof.put("proofSha256",FormWorkspaceService.hash(Map.of("request",request,"proof",new LinkedHashMap<>(proof))));changed.put("request",request);changed.put("proof",proof);return changed;
  }
  @Test void fairyUploadRequiresMetadataResponseBindingBeforeOneExactByteTransfer() throws Exception {
    var prepared=readyFairyProgram();var proposal=fairyProposal(prepared,"upload",Map.of("ref","e0","tag","input","type","file","name","성적증명서","accept",List.of(".pdf"),"valuePresent",false));
    var material=resolve(prepared,proposal);var lease=fairyLease(prepared,proposal,material,"upload");var file=(Map<String,Object>)material.get("file");
    String source=(String)material.get("sha256"),url="https://storage.example.com/object?signature=private-marker";
    var base=fileRequest(prepared,proposal,material,lease,List.of(source),"1".repeat(64));
    var metadata=proofInput(base,"POST","https://app.fairy.im/api/project/uploadStorage/42","multipart/form-data","1".repeat(64),500,fairyProtocol("upload_metadata"));
    var bytesProtocol=fairyProtocol("upload_bytes");bytesProtocol.put("priorResponseSha256","2".repeat(64));bytesProtocol.put("issuedUrlSha256",FormObservationValidator.hash(url));bytesProtocol.put("fileReferenceSha256","3".repeat(64));
    var bytes=proofInput(base,"PUT",url,(String)file.get("mimeType"),source,((Number)file.get("sizeBytes")).longValue(),bytesProtocol);
    pcAction(prepared,"request-authorize",bytes).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PROTOCOL_RESPONSE_REQUIRED"));
    pcAction(prepared,"request-authorize",proofInput(metadata,"POST","https://app.fairy.im/api/project/uploadStorage/43","multipart/form-data","1".repeat(64),500,fairyProtocol("upload_metadata"))).andExpect(status().isUnprocessableContent());
    pcAction(prepared,"request-authorize",proofInput(metadata,"POST","https://app.fairy.im/api/project/uploadStorage/42","multipart/form-data","1".repeat(64),500,null)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_SCOPE_MISMATCH"));
    var response=deviceBody(prepared);for(String key:List.of("sequence","siteSessionId","observationHash","pageRevision","leaseId","operationId"))response.put(key,metadata.get(key));
    response.put("metadataRequestProofSha256",((Map<?,?>)metadata.get("proof")).get("proofSha256"));response.put("responseSha256","2".repeat(64));response.put("issuedUrl",url);
    response.put("fileReferenceSha256","3".repeat(64));response.put("sourceSha256",source);response.put("fieldBindingSha256","d".repeat(64));response.put("responseStatus",200);
    pcAction(prepared,"protocol-response",response).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PROTOCOL_METADATA_REQUIRED"));
    pcAction(prepared,"request-authorize",metadata).andExpect(status().isOk());
    pcAction(prepared,"request-authorize",bytes).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PROTOCOL_RESPONSE_REQUIRED"));
    var wrong=new HashMap<>(response);wrong.put("sourceSha256","f".repeat(64));pcAction(prepared,"protocol-response",wrong).andExpect(status().isConflict());
    wrong=new HashMap<>(response);wrong.put("issuedUrl","https://127.0.0.1/object?signature=x");pcAction(prepared,"protocol-response",wrong).andExpect(status().isUnprocessableContent());
    pcAction(prepared,"protocol-response",response).andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(true));
    pcAction(prepared,"protocol-response",response).andExpect(status().isOk());
    wrong=new HashMap<>(response);wrong.put("responseSha256","4".repeat(64));pcAction(prepared,"protocol-response",wrong).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PROTOCOL_RESPONSE_CONFLICT"));
    pcAction(prepared,"request-authorize",proofInput(bytes,"PUT",url,"image/png",source,((Number)file.get("sizeBytes")).longValue(),bytesProtocol)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RAW_FILE_CHANGED"));
    var altered=new HashMap<>(bytesProtocol);altered.put("fileReferenceSha256","5".repeat(64));
    pcAction(prepared,"request-authorize",proofInput(bytes,"PUT",url,(String)file.get("mimeType"),source,((Number)file.get("sizeBytes")).longValue(),altered)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_PROTOCOL_RESPONSE_CHANGED"));
    pcAction(prepared,"request-authorize",bytes).andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1));
    pcAction(prepared,"request-authorize",bytes).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_ALREADY_GRANTED"));
    String stored=jdbc.queryForObject("SELECT request_grants_json FROM automation_action_lease WHERE id=?",String.class,lease.get("leaseId"));
    assertThat(stored).doesNotContain("private-marker","storage.example.com","kimm.fairy.im","proof.pdf");
    assertThat(((List<?>)FormObservationValidator.read(stored).get("requests"))).hasSize(2);
    // 만료한 업로드의 권한을 되살리지 않고 새 승인에서 참조 증거만 재사용한다.
    var oldReceipt=baseReceipt(prepared,proposal,material,"upload");
    oldReceipt.put("network",networkHashes((List<Map<String,Object>>)FormObservationValidator.read(stored).get("requests")));
    var ack=deviceBody(prepared);ack.put("receipt",oldReceipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    stopProgram(prepared,List.of(oldReceipt));jdbc.update("UPDATE automation_action_program SET expires_at=TIMESTAMP '2020-01-01 00:00:00' WHERE id=?",prepared.program.get("id"));
    var beforeRows=jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"));
    var fresh=recoveryProgram(prepared);
    assertThat(fresh.program.get("protocolRecoverySourceJobId")).isEqualTo(prepared.job.get("id"));
    pcAction(fresh,"program",deviceBody(fresh)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_DEVICE_UPGRADE_REQUIRED"));
    mvc.perform(post("/api/v1/pc-question-agent/devices/"+device.get("deviceId")+"/input/jobs/"+fresh.job.get("id")+"/actions/program")
        .header("Authorization","Bearer "+device.get("credential")).header("X-Jobis-Capabilities","generic-action.v1,generic-protocol-recovery.v1")
        .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(deviceBody(fresh)))).andExpect(status().isOk());
    var fields=List.of(Map.of("operationId","f".repeat(64),"receiptSha256",FormWorkspaceService.hash(oldReceipt),"materialRef",material.get("materialRef"),"sourceSha256",source,"fieldBindingSha256","d".repeat(64),"fileReferenceSha256","3".repeat(64)));
    var recovery=recoveryProof(prepared,fields);var evidence=deviceBody(fresh);evidence.put("siteSessionId",UUID.randomUUID().toString());evidence.put("recovery",recovery);
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isOk()).andExpect(jsonPath("$.entries[0].kind").value("file"));
    var changed=new HashMap<>(recovery);changed.put("currentBaselineSha256","8".repeat(64));evidence.put("recovery",changed);
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent());evidence.put("recovery",recovery);
    var changedField=new HashMap<>(fields.getFirst());changedField.put("fileReferenceSha256","9".repeat(64));changed=new HashMap<>(recovery);changed.put("fields",List.of(changedField));evidence.put("recovery",changed);
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_UPLOAD_CHANGED"));
    var upload=fairyProposal(fresh,"upload",Map.of("ref","e0","tag","input","type","file","name","성적증명서","accept",List.of(".pdf"),"valuePresent",false));var selected=resolve(fresh,upload);
    var reupload=authorization(fresh,upload,selected);var reuploadPlan=(Map<String,Object>)reupload.get("plan");reuploadPlan.put("origin","https://kimm.fairy.im");reuploadPlan.put("pageUrl","https://kimm.fairy.im/application/application-forms/42?page=3");reuploadPlan.put("operation","upload");reupload.put("requestSha256",FormWorkspaceService.hash(reuploadPlan));
    pcAction(fresh,"authorize",reupload).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_REUPLOAD_FORBIDDEN"));
    var input=proposalInput(fresh,2);input.put("pageOrigin","https://kimm.fairy.im");input.put("elements",List.of(Map.of("ref","e0","tag","button","role","button","name","임시저장")));
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","click","element_ref","e0"),"synthetic"));
    var saving=body(pcAction(fresh,"suggest",input).andExpect(status().isOk()));var saveLease=fairyLease(fresh,saving,Map.of(),"click");
    var saveBase=fileRequest(fresh,saving,Map.of(),saveLease,List.of(source),"a".repeat(64));var saveProof=(Map<String,Object>)saveBase.get("proof");saveProof.put("effect","draft_save");saveProof.put("draftIntentVerified",true);
    var protocol=fairyProtocol("draft_save");protocol.put("principalSha256","6".repeat(64));protocol.put("beforeFormSha256","7".repeat(64));protocol.put("afterFormSha256","7".repeat(64));
    pcAction(fresh,"request-authorize",proofInput(saveBase,"POST","https://app.fairy.im/api/project/42/3/forms","application/json","a".repeat(64),800,protocol)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_PROOF_REQUIRED"));
    protocol.put("recovery",recovery);var saveRequest=proofInput(saveBase,"POST","https://app.fairy.im/api/project/42/3/forms","application/json","a".repeat(64),800,protocol);
    pcAction(fresh,"request-authorize",saveRequest).andExpect(status().isOk());
    var saveRow=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",saveLease.get("leaseId"));
    var saveReceipt=baseReceipt(fresh,saving,Map.of(),"click");saveReceipt.put("verified",false);saveReceipt.put("saveRequested",true);saveReceipt.put("status","save_requested_unverified");saveReceipt.put("protocolRecovery",WebActionFairyProtocol.recoverySummary(saveRow));
    saveReceipt.put("network",networkHashes((List<Map<String,Object>>)FormObservationValidator.read((String)saveRow.get("request_grants_json")).get("requests")));
    ack=deviceBody(fresh);ack.put("receipt",saveReceipt);pcAction(fresh,"receipt",ack).andExpect(status().isOk());
    var readback=Map.of("schemaVersion","generic-readback.v1","status","partial","freshContext",true,"writeRequests",0,"fields",List.of(),"files",List.of(Map.of("operationId","f".repeat(64),"materialRef",material.get("materialRef"),"sourceSha256",source,"status","display_match","verificationLevel","display")));
    var result=deviceBody(fresh);result.put("receipts",List.of(saveReceipt));result.put("status","save_requested_unverified");result.put("submissionAuthorized",false);result.put("readback",readback);
    pcAction(fresh,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.protocolRecovery.restoredFiles").value(1)).andExpect(jsonPath("$.protocolRecovery.domInputs").value(0)).andExpect(jsonPath("$.readback.status").value("partial"))
        .andExpect(jsonPath("$.receipts[0].saveRequested").value(true)).andExpect(jsonPath("$.receipts[0].network.writeRequests").value(1))
        .andExpect(jsonPath("$.receipts[0].network.requestMethods[0]").value("POST")).andExpect(jsonPath("$.receipts[0].protocolPreservation.baselineSha256").value("5".repeat(64)))
        .andExpect(jsonPath("$.receipts[0].protocolPreservation.beforeFormSha256").value("7".repeat(64))).andExpect(jsonPath("$.persisted").value(false));
    assertThat(jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prepared.program.get("id"))).isEqualTo(beforeRows);
  }
  Map<String,Object> baseReceipt(Prepared prepared,Map<String,Object> proposal,Map<String,Object> material,String action){
    var r=new LinkedHashMap<String,Object>();r.put("operationId","f".repeat(64));r.put("ownerId","1");r.put("jobId",prepared.job.get("id"));r.put("pageRevision",proposal.get("pageRevision"));r.put("elementRef","e0");
    r.put("materialRef",material.get("materialRef"));r.put("sourceSha256",material.get("sha256"));r.put("action",action);r.put("verified",true);r.put("status","input_verified");r.put("submissionAuthorized",false);return r;
  }
  Map<String,Object> networkHashes(List<Map<String,Object>> grants){return Map.of("writeRequests",grants.size(),"requestHashes",grants.stream().map(g->Map.of("method",g.get("method"),"urlSha256",g.get("urlSha256"),"bodySha256",g.get("bodySha256"))).toList());}
  Prepared recoveryProgram(Prepared previous)throws Exception{
    var request=new HashMap<>(programInput());request.put("protocolRecoverySourceJobId",previous.job.get("id"));
    var stored=jdbc.queryForMap("SELECT selection_json,preview_hash FROM automation_action_program WHERE id=?",previous.program.get("id"));request.put("selection",json.readValue((String)stored.get("selection_json"),Map.class));request.put("previewHash",stored.get("preview_hash"));
    String job=UUID.randomUUID().toString();var approved=body(approveProgram(job,request).andExpect(status().isOk()));return new Prepared((Map<String,Object>)jobs.claim((String)device.get("deviceId"),(String)device.get("credential"),true).get("job"),approved);
  }
  Map<String,Object> recoveryProof(Prepared previous,List<?> fields){return new LinkedHashMap<>(Map.of("version","fairy-prepared-draft-recovery.v1","priorJobId",previous.job.get("id"),"priorProgramId",previous.program.get("id"),"previousBaselineSha256","5".repeat(64),"currentBaselineSha256","5".repeat(64),"principalSha256","6".repeat(64),"fields",fields));}
  private static final String MRS_ORIGIN="https://wins21.recruiter.co.kr",MRS_RECOVERY_PAGE=MRS_ORIGIN+"/v1/applicant/resume-form/12?step=2";
  void mrsRecoveryTarget(){when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",MRS_ORIGIN+"/career/jobs/9","title","합성 프로토콜","positionName","시험"));}
  Map<String,Object> mrsRecoveryProposal(Prepared prepared,String action,Map<String,Object> element,String session)throws Exception{
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action",action,"element_ref","e0"),"synthetic"));
    var surface=new LinkedHashMap<>(element);surface.putIfAbsent("role","");
    var request=proposalInput(prepared,1);request.put("pageOrigin",MRS_ORIGIN);request.put("siteSessionId",session);request.put("elements",List.of(surface));
    return body(pcAction(prepared,"suggest",request).andExpect(status().isOk()));
  }
  Map<String,Object> mrsRecoveryLease(Prepared prepared,Map<String,Object> proposal,Map<String,Object> material,String action)throws Exception{
    var request=authorization(prepared,proposal,material);var plan=(Map<String,Object>)request.get("plan");plan.put("origin",MRS_ORIGIN);plan.put("pageUrl",MRS_RECOVERY_PAGE);plan.put("operation",action);
    request.put("requestSha256",FormWorkspaceService.hash(plan));return body(pcAction(prepared,"authorize",request).andExpect(status().isOk()));
  }
  Map<String,Object> mrsRecoveryField(Map<String,Object> receipt){
    return new LinkedHashMap<>(Map.of("operationId",receipt.get("operationId"),"receiptSha256",FormWorkspaceService.hash(receipt),"materialRef",receipt.get("materialRef"),
        "sourceSha256",receipt.get("sourceSha256"),"fieldBindingSha256","d".repeat(64),"receipt",receipt));
  }
  Map<String,Object> mrsRecoveryProof(Prepared prior,List<?> fields){var proof=recoveryProof(prior,fields);proof.put("version","mrs-prepared-draft-recovery.v1");proof.put("pageUrl",MRS_RECOVERY_PAGE);return proof;}
  @Test void mrsRecoveryRevalidatesNewSessionPageBaselineAndOriginalAcknowledgement()throws Exception{
    mrsRecoveryTarget();var prior=readyEducationProgram("school","합성 학교");String oldSession="00000000-0000-4000-8000-000000000214",newSession=UUID.randomUUID().toString();
    var proposal=mrsRecoveryProposal(prior,"fill",Map.of("ref","e0","tag","input","role","textbox","name","학교명","valuePresent",false),oldSession);
    var material=resolve(prior,proposal);mrsRecoveryLease(prior,proposal,material,"fill");var receipt=baseReceipt(prior,proposal,material,"fill");receipt.put("network",Map.of("writeRequests",0));
    var ack=deviceBody(prior);ack.put("receipt",receipt);pcAction(prior,"receipt",ack).andExpect(status().isOk());stopProgram(prior,List.of(receipt));
    var originalRows=jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prior.program.get("id"));
    var fresh=recoveryProgram(prior);var field=mrsRecoveryField(receipt);var recovery=mrsRecoveryProof(prior,List.of(field));var evidence=deviceBody(fresh);evidence.put("siteSessionId",newSession);evidence.put("recovery",recovery);
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isOk()).andExpect(jsonPath("$.inputAuthorized").value(true));
    for(int count:List.of(31,120)){recovery.put("fields",Collections.nCopies(count,field));pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_INCOMPLETE"));}
    recovery.put("fields",Collections.nCopies(121,field));pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_INVALID"));recovery.put("fields",List.of(field));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,fresh.program.get("id"))).isZero();
    evidence.put("siteSessionId",oldSession);pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_SESSION_CHANGED"));evidence.put("siteSessionId",newSession);
    recovery.put("currentBaselineSha256","8".repeat(64));pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent());recovery.put("currentBaselineSha256","5".repeat(64));
    for(String page:List.of(MRS_RECOVERY_PAGE.replace("/12?","/13?"),MRS_RECOVERY_PAGE.replace("step=2","step=3"))){recovery.put("pageUrl",page);pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent());}recovery.put("pageUrl",MRS_RECOVERY_PAGE);
    var changedReceipt=new HashMap<>(receipt);changedReceipt.put("verified",false);field.put("receipt",changedReceipt);pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_ACK_CHANGED"));field.put("receipt",receipt);
    var save=mrsRecoveryProposal(fresh,"click",Map.of("ref","e0","tag","button","type","button","name","임시저장"),newSession);var lease=mrsRecoveryLease(fresh,save,Map.of(),"click");
    var base=fileRequest(fresh,save,Map.of(),lease,List.of((String)material.get("sha256")),"a".repeat(64));var proof=(Map<String,Object>)base.get("proof");proof.put("effect","draft_save");proof.put("draftIntentVerified",true);
    String url="https://api-mrs-apl.recruiter.co.kr/applicant/v1/resume/step2";var protocol=new LinkedHashMap<String,Object>(Map.of("adapter","mrs-step.v1","stage","draft_save","pageUrl",MRS_RECOVERY_PAGE,"fieldBindingSha256","d".repeat(64),"principalSha256","6".repeat(64),"beforeFormSha256","7".repeat(64),"afterFormSha256","7".repeat(64),"recovery",recovery));
    pcAction(fresh,"request-authorize",proofInput(base,"PUT",url,"application/json","a".repeat(64),800,protocol)).andExpect(status().isUnprocessableContent());
    protocol.put("currentDomVerified",true);protocol.put("principalSha256","8".repeat(64));pcAction(fresh,"request-authorize",proofInput(base,"PUT",url,"application/json","a".repeat(64),800,protocol)).andExpect(status().isUnprocessableContent());protocol.put("principalSha256","6".repeat(64));
    var saveRequest=proofInput(base,"PUT",url,"application/json","a".repeat(64),800,protocol);pcAction(fresh,"request-authorize",saveRequest).andExpect(status().isOk());
    pcAction(fresh,"request-authorize",saveRequest).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_ALREADY_SAVED"));
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_ALREADY_SAVED"));
    var saved=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"));var summary=WebActionFairyProtocol.recoverySummary(saved);
    assertThat(summary).containsEntry("version","mrs-prepared-draft-recovery.v1").containsEntry("domInputs",1L).containsEntry("fileTransfers",0).containsEntry("currentDomVerified",true);
    var saveReceipt=baseReceipt(fresh,save,Map.of(),"click");saveReceipt.put("verified",false);saveReceipt.put("status","save_requested_unverified");saveReceipt.put("saveRequested",true);saveReceipt.put("protocolRecovery",summary);
    saveReceipt.put("network",networkHashes((List<Map<String,Object>>)FormObservationValidator.read((String)saved.get("request_grants_json")).get("requests")));ack=deviceBody(fresh);ack.put("receipt",saveReceipt);pcAction(fresh,"receipt",ack).andExpect(status().isOk());
    var readback=Map.of("schemaVersion","generic-readback.v1","status","verified","freshContext",true,"writeRequests",0,"fields",List.of(Map.of("operationId","f".repeat(64),"materialRef",material.get("materialRef"),"sourceSha256",material.get("sha256"),"status","exact_match","stateSha256","d".repeat(64))),"files",List.of());
    var result=deviceBody(fresh);result.put("receipts",List.of(saveReceipt));result.put("status","save_requested_unverified");result.put("submissionAuthorized",false);result.put("readback",readback);
    pcAction(fresh,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.readback.status").value("verified")).andExpect(jsonPath("$.persisted").value(false));
    assertThat(jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prior.program.get("id"))).isEqualTo(originalRows);
  }
  @Test void mrsRecoveryRetainsFailedUploadReceiptAndRequiresMatchingDownloadedBytes()throws Exception{
    mrsRecoveryTarget();var prior=readyProgram();var proposal=mrsRecoveryProposal(prior,"upload",Map.of("ref","e0","tag","input","type","file","name","성적증명서","accept",List.of(".pdf"),"valuePresent",false),"00000000-0000-4000-8000-000000000214");
    var material=resolve(prior,proposal);var lease=mrsRecoveryLease(prior,proposal,material,"upload");
    var base=fileRequest(prior,proposal,material,lease,List.of((String)material.get("sha256")),"1".repeat(64));
    var protocol=Map.<String,Object>of("adapter","mrs-step.v1","stage","upload_file","pageUrl",MRS_RECOVERY_PAGE,"fieldBindingSha256","d".repeat(64));
    pcAction(prior,"request-authorize",proofInput(base,"POST","https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/upload/resume?systemResumeItemSn=143","multipart/form-data","1".repeat(64),500,protocol)).andExpect(status().isOk());
    var receipt=baseReceipt(prior,proposal,material,"upload");receipt.put("status","needs_review");receipt.put("verified",false);receipt.put("uploadCompleteVerified",false);receipt.put("writeAttempted",true);receipt.put("errorCode","PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED");
    var ack=deviceBody(prior);ack.put("receipt",receipt);pcAction(prior,"receipt",ack).andExpect(status().isOk());stopProgram(prior,List.of(receipt));
    var original=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"));assertThat(original.get("state")).isEqualTo("needs_review");
    var fresh=recoveryProgram(prior);var field=mrsRecoveryField(receipt);field.put("fileReferenceSha256","3".repeat(64));var recovery=mrsRecoveryProof(prior,List.of(field));var evidence=deviceBody(fresh);evidence.put("siteSessionId",UUID.randomUUID().toString());evidence.put("recovery",recovery);
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_UPLOAD_UNCONFIRMED"));
    var transfer=new LinkedHashMap<String,Object>(Map.of("version","mrs-retained-upload.v1","verification","retained_reference_bytes","prepared",true,"dispatched",true,"uploaded",true,"currentBytesSha256","0".repeat(64)));field.put("uploadEvidence",transfer);
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent());transfer.put("currentBytesSha256",material.get("sha256"));
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isOk()).andExpect(jsonPath("$.entries[0].kind").value("file"));
    field.put("fieldBindingSha256","0".repeat(64));pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_UPLOAD_CHANGED"));
    assertThat(jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"))).isEqualTo(original);
  }
  @Test void mrsRecoveryAcceptsTheRecordedReadOnlyRecheckWithoutRewritingItsFailedReceipt()throws Exception{
    mrsRecoveryTarget();var prior=readyEducationProgram("school","합성 학교");
    var proposal=mrsRecoveryProposal(prior,"fill",Map.of("ref","e0","tag","input","role","textbox","name","학교명","valuePresent",false),"00000000-0000-4000-8000-000000000214");var material=resolve(prior,proposal);
    var request=authorization(prior,proposal,material);var plan=(Map<String,Object>)request.get("plan");plan.put("origin",MRS_ORIGIN);plan.put("pageUrl",MRS_RECOVERY_PAGE);plan.put("sourceScopeKey","c".repeat(64));request.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prior,"authorize",request).andExpect(status().isOk());
    var receipt=baseReceipt(prior,proposal,material,"fill");receipt.put("status","needs_review");receipt.put("verified",false);receipt.put("writeAttempted",true);receipt.put("errorCode","PC_EXACT_FILL_MISMATCH");receipt.put("sourceScopeKey","c".repeat(64));
    var ack=deviceBody(prior);ack.put("receipt",receipt);pcAction(prior,"receipt",ack).andExpect(status().isOk());stopProgram(prior,List.of(receipt));
    var resume=resumeInput(prior,1,List.of(receipt));resume.put("effectRechecks",List.of(Map.of("receipt",receipt,"stateSha256","d".repeat(64),"sourceSha256",material.get("sha256"),"fieldBindingSha256","d".repeat(64),"verification","same_live_selected_value","writeAttempted",false)));
    var resumed=body(pcAction(prior,"resume",resume).andExpect(status().isOk()));stopProgram(new Prepared((Map<String,Object>)resumed.get("job"),prior.program),List.of(receipt));
    var original=jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prior.program.get("id"));var originalRecheck=jdbc.queryForList("SELECT * FROM automation_action_resume WHERE program_id=?",prior.program.get("id"));
    var fresh=recoveryProgram(prior);var field=mrsRecoveryField(receipt);var recovery=mrsRecoveryProof(prior,List.of(field));var evidence=deviceBody(fresh);evidence.put("siteSessionId",UUID.randomUUID().toString());evidence.put("recovery",recovery);
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isOk());field.put("fieldBindingSha256","b".repeat(64));
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_ACK_CHANGED"));
    assertThat(jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prior.program.get("id"))).isEqualTo(original);
    assertThat(jdbc.queryForList("SELECT * FROM automation_action_resume WHERE program_id=?",prior.program.get("id"))).isEqualTo(originalRecheck);
  }
  @Test void mrsRecoveryRejectsNextBeforeIssuingEitherActionOrNetworkPermission()throws Exception{
    mrsRecoveryTarget();var prior=readyProgram();stopProgram(prior,List.of());var fresh=recoveryProgram(prior);
    var next=mrsRecoveryProposal(fresh,"click",Map.of("ref","e0","tag","button","type","button","name","다음"),UUID.randomUUID().toString());
    var action=authorization(fresh,next,Map.of());var plan=(Map<String,Object>)action.get("plan");plan.put("origin",MRS_ORIGIN);plan.put("pageUrl",MRS_RECOVERY_PAGE);plan.put("operation","click");action.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(fresh,"authorize",action).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_USE_DRAFT_SAVE"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,fresh.program.get("id"))).isZero();
    var base=fileRequest(fresh,next,Map.of(),Map.of("leaseId",UUID.randomUUID().toString()),List.of(),"a".repeat(64));var proof=(Map<String,Object>)base.get("proof");proof.put("effect","draft_save");proof.put("draftIntentVerified",true);
    var recovery=mrsRecoveryProof(prior,List.of(Map.of("operationId","f".repeat(64),"receiptSha256","a".repeat(64),"materialRef","profile:synthetic","sourceSha256","a".repeat(64),"fieldBindingSha256","d".repeat(64))));
    var protocol=Map.<String,Object>of("adapter","mrs-step.v1","stage","draft_save","pageUrl",MRS_RECOVERY_PAGE,"fieldBindingSha256","d".repeat(64),"principalSha256","6".repeat(64),"beforeFormSha256","7".repeat(64),"afterFormSha256","7".repeat(64),"recovery",recovery,"currentDomVerified",true);
    pcAction(fresh,"request-authorize",proofInput(base,"PUT","https://api-mrs-apl.recruiter.co.kr/applicant/v1/resume/step2","application/json","a".repeat(64),800,protocol)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_USE_DRAFT_SAVE"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,fresh.program.get("id"))).isZero();
  }
  @Test void fairyRecoveryUsesFreshScopeAndExactPriorProfileAcknowledgementWithoutReinput()throws Exception{
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl","https://kimm.fairy.im/application/application-forms/42?page=3","title","합성 프로토콜","positionName","시험"));
    var prior=readyEducationProgram("school","합성 학교");
    assertThat(jdbc.queryForObject("SELECT recovery_source_job_id FROM automation_action_program WHERE id=?",String.class,prior.program.get("id"))).isNull();
    var proposal=fairyProposal(prior,"fill",Map.of("ref","e0","tag","input","type","text","name","학교명","valuePresent",false));var material=resolve(prior,proposal);
    fairyLease(prior,proposal,material,"fill");var receipt=baseReceipt(prior,proposal,material,"fill");receipt.put("network",Map.of("writeRequests",0));
    var ack=deviceBody(prior);ack.put("receipt",receipt);pcAction(prior,"receipt",ack).andExpect(status().isOk());stopProgram(prior,List.of(receipt));
    var oldRows=jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prior.program.get("id"));
    jdbc.update("UPDATE automation_action_program SET expires_at=TIMESTAMP '2020-01-01 00:00:00' WHERE id=?",prior.program.get("id"));
    var fresh=recoveryProgram(prior);var field=new LinkedHashMap<String,Object>(Map.of("operationId","f".repeat(64),"receiptSha256",FormWorkspaceService.hash(receipt),"materialRef",material.get("materialRef"),"sourceSha256",material.get("sha256"),"fieldBindingSha256","d".repeat(64)));
    var recovery=recoveryProof(prior,List.of(field));var evidence=deviceBody(fresh);evidence.put("siteSessionId",UUID.randomUUID().toString());evidence.put("recovery",recovery);
    pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isOk()).andExpect(jsonPath("$.entries[0].kind").value("field"));
    recovery.put("fields",Collections.nCopies(31,field));pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_INVALID"));recovery.put("fields",List.of(field));
    var changed=new HashMap<>(field);changed.put("receiptSha256","0".repeat(64));recovery.put("fields",List.of(changed));pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent());
    changed=new HashMap<>(field);changed.put("sourceSha256","0".repeat(64));recovery.put("fields",List.of(changed));pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent());
    recovery.put("fields",List.of(field));recovery.put("priorJobId",UUID.randomUUID().toString());pcAction(fresh,"recovery-evidence",evidence).andExpect(status().isUnprocessableContent());recovery.put("priorJobId",prior.job.get("id"));
    var wrongOwner=new HashMap<>(evidence);wrongOwner.put("expectedOwnerId","2");pcAction(fresh,"recovery-evidence",wrongOwner).andExpect(status().isConflict());
    var next=fairyProposal(fresh,"fill",Map.of("ref","e0","tag","input","type","text","name","학교명","valuePresent",false));var selected=resolve(fresh,next);
    var retry=authorization(fresh,next,selected);var plan=(Map<String,Object>)retry.get("plan");plan.put("origin","https://kimm.fairy.im");plan.put("pageUrl","https://kimm.fairy.im/application/application-forms/42?page=3");retry.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(fresh,"authorize",retry).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RECOVERY_REINPUT_FORBIDDEN"));
    assertThat(jdbc.queryForList("SELECT * FROM automation_action_lease WHERE program_id=?",prior.program.get("id"))).isEqualTo(oldRows);
  }
  @Test void fairyDraftAllowsOnlyCurrentStepTemporarySaveAndPreservedBaseline() throws Exception {
    var prepared=readyFairyProgram();var proposal=fairyProposal(prepared,"click",Map.of("ref","e0","tag","button","type","button","name","임시저장"));
    var lease=fairyLease(prepared,proposal,Map.of(),"click");
    var base=fileRequest(prepared,proposal,Map.of(),lease,List.of(),"1".repeat(64));var proof=(Map<String,Object>)base.get("proof");proof.put("effect","draft_save");proof.put("draftIntentVerified",true);
    var protocol=fairyProtocol("draft_save");protocol.put("principalSha256","6".repeat(64));protocol.put("beforeFormSha256","7".repeat(64));protocol.put("afterFormSha256","7".repeat(64));
    var request=proofInput(base,"POST","https://app.fairy.im/api/project/42/3/forms","application/json","1".repeat(64),800,protocol);
    var wrong=new HashMap<>(protocol);wrong.put("afterFormSha256","8".repeat(64));pcAction(prepared,"request-authorize",proofInput(request,"POST","https://app.fairy.im/api/project/42/3/forms","application/json","1".repeat(64),800,wrong)).andExpect(status().isUnprocessableContent());
    wrong=new HashMap<>(protocol);wrong.put("pageUrl","https://kimm.fairy.im/application/application-forms/42?page=2");pcAction(prepared,"request-authorize",proofInput(request,"POST","https://app.fairy.im/api/project/42/2/forms","application/json","1".repeat(64),800,wrong)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_PROTOCOL_PAGE_CHANGED"));
    pcAction(prepared,"request-authorize",proofInput(request,"POST","https://app.fairy.im/api/project/42/3/submit","application/json","1".repeat(64),800,protocol)).andExpect(status().isUnprocessableContent());
    pcAction(prepared,"request-authorize",request).andExpect(status().isOk());
    pcAction(prepared,"request-authorize",request).andExpect(status().isConflict());
  }
  @Test void mrsDraftBindsObservedStepAndReportsPreservationWithoutClaimingCompletion() throws Exception {
    String origin="https://wins21.recruiter.co.kr",page=origin+"/v1/applicant/resume-form/12?step=1",url="https://api-mrs-apl.recruiter.co.kr/applicant/v1/resume/step1";
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",origin+"/career/jobs/9","title","합성 프로토콜","positionName","시험"));
    var prepared=readyProgram();when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","click","element_ref","e0"),"synthetic"));
    var input=proposalInput(prepared,1);input.put("pageOrigin",origin);input.put("elements",List.of(Map.of("ref","e0","tag","button","type","button","role","button","name","임시저장")));
    var proposal=body(pcAction(prepared,"suggest",input).andExpect(status().isOk()));
    var authorization=authorization(prepared,proposal,Map.of());var plan=(Map<String,Object>)authorization.get("plan");plan.put("origin",origin);plan.put("pageUrl",page);plan.put("operation","click");authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    var lease=body(pcAction(prepared,"authorize",authorization).andExpect(status().isOk()));
    var base=fileRequest(prepared,proposal,Map.of(),lease,List.of(),"1".repeat(64));var proof=(Map<String,Object>)base.get("proof");proof.put("effect","draft_save");proof.put("draftIntentVerified",true);
    var protocol=new HashMap<String,Object>(Map.of("adapter","mrs-step.v1","stage","draft_save","pageUrl",page,"fieldBindingSha256","d".repeat(64),"principalSha256","6".repeat(64),"beforeFormSha256","7".repeat(64),"afterFormSha256","7".repeat(64)));
    var request=proofInput(base,"PUT",url,"application/json","1".repeat(64),800,protocol);
    var wrong=new HashMap<>(protocol);wrong.put("pageUrl",origin+"/v1/applicant/resume-form/13?step=1");
    pcAction(prepared,"request-authorize",proofInput(base,"PUT",url,"application/json","1".repeat(64),800,wrong)).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_PROTOCOL_PAGE_CHANGED"));
    pcAction(prepared,"request-authorize",request).andExpect(status().isOk());pcAction(prepared,"request-authorize",request).andExpect(status().isConflict());
    var row=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"));var grants=(List<Map<String,Object>>)FormObservationValidator.read((String)row.get("request_grants_json")).get("requests");
    var receipt=baseReceipt(prepared,proposal,Map.of(),"click");receipt.put("verified",false);receipt.put("saveRequested",true);receipt.put("status","save_requested_unverified");receipt.put("network",networkHashes(grants));
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    var result=deviceBody(prepared);result.put("status","save_requested_unverified");result.put("receipts",List.of(receipt));result.put("submissionAuthorized",false);
    pcAction(prepared,"result",result).andExpect(status().isOk()).andExpect(jsonPath("$.receipts[0].protocolPreservation.adapter").value("mrs-step.v1"))
      .andExpect(jsonPath("$.receipts[0].protocolPreservation.wholeFormComplete").value(false)).andExpect(jsonPath("$.persisted").value(false));
  }
  @Test void mrsNextStepAcknowledgesOnlyItsDraftWriteAndKeepsTheProgramOpen() throws Exception {
    mrsSavedStepResume(1);
  }
  @Test void mrsSecondStepResumeBindsWholeManifestToOriginalFormAndPrincipal() throws Exception {
    mrsSavedStepResume(2);
  }
  @Test void mrsThirdStepResumeBindsWholeManifestToOriginalFormAndPrincipal() throws Exception {
    mrsSavedStepResume(3);
  }
  private void mrsSavedStepResume(int step) throws Exception {
    String origin="https://wins21.recruiter.co.kr",page=origin+"/v1/applicant/resume-form/12?step="+step,url="https://api-mrs-apl.recruiter.co.kr/applicant/v1/resume/step"+step;
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",origin+"/career/jobs/9","title","합성 프로토콜","positionName","시험"));
    var prepared=readyProgram();when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","click","element_ref","e0"),"synthetic"));
    var input=proposalInput(prepared,1);input.put("pageOrigin",origin);input.put("elements",List.of(Map.of("ref","e0","tag","button","type","button","role","button","name","다음")));
    var proposal=body(pcAction(prepared,"suggest",input).andExpect(status().isOk()));
    var authorization=authorization(prepared,proposal,Map.of());var plan=(Map<String,Object>)authorization.get("plan");plan.put("origin",origin);plan.put("pageUrl",page);plan.put("operation","click");authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    var lease=body(pcAction(prepared,"authorize",authorization).andExpect(status().isOk()));
    var base=fileRequest(prepared,proposal,Map.of(),lease,List.of(),"1".repeat(64));var proof=(Map<String,Object>)base.get("proof");proof.put("effect","draft_save");proof.put("draftIntentVerified",true);
    var protocol=Map.<String,Object>of("adapter","mrs-step.v1","stage","draft_save","pageUrl",page,"fieldBindingSha256","d".repeat(64),"principalSha256","6".repeat(64),"beforeFormSha256","7".repeat(64),"afterFormSha256","7".repeat(64));
    var request=proofInput(base,"PUT",url,"application/json","1".repeat(64),800,protocol);
    pcAction(prepared,"request-authorize",request).andExpect(status().isOk());
    var row=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"));var grants=(List<Map<String,Object>>)FormObservationValidator.read((String)row.get("request_grants_json")).get("requests");
    var receipt=baseReceipt(prepared,proposal,Map.of(),"click");receipt.put("verified",false);receipt.put("saveRequested",false);receipt.put("stepSaveRequested",true);receipt.put("status","action_dispatched");receipt.put("network",networkHashes(grants));
    receipt.put("network",Map.of("writeRequests",1,"requestHashes",grants.stream().map(g->Map.of("method",g.get("method"),"urlSha256",g.get("urlSha256"),"bodySha256",g.get("bodySha256"),"responseReceived",true,"httpStatus",200)).toList()));
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());
    pcAction(prepared,"program",deviceBody(prepared)).andExpect(status().isOk());
    pcAction(prepared,"request-authorize",request).andExpect(status().isConflict());
    stopProgram(prepared,List.of(receipt));var resume=resumeInput(prepared,1,List.of(receipt));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_RESUME_USE_READBACK"));
    var stored=new LinkedHashMap<String,Object>(Map.of("schemaVersion","mrs-step-readback.v1","status","verified","freshContext",true,"writeRequests",0,
        "verificationLevel","stored_values_and_file_references","wholeFormComplete",false,"pageUrlSha256",FormObservationValidator.hash(page),"manifestSha256","0".repeat(64)));
    resume.put("savedSteps",List.of(Map.of("receipt",receipt,"readback",stored)));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_SAVED_STEP_CHANGED"));
    var manifest=new LinkedHashMap<String,Object>(Map.of("principalSha256","6".repeat(64),"formSha256","7".repeat(64),"targetSha256","8".repeat(64),"state","draft",
        "fields",List.of(Map.of("key","mrs-"+"9".repeat(24),"kind","TEXT","sha256","a".repeat(64)))));
    stored.put("manifest",manifest);stored.put("manifestSha256","7".repeat(64));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_SAVED_STEP_CHANGED"));
    for(String key:List.of("formSha256","principalSha256")){
      var original=manifest.get(key);manifest.put(key,"0".repeat(64));stored.put("manifestSha256",FormWorkspaceService.hash(manifest));
      pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_SAVED_STEP_CHANGED"));manifest.put(key,original);
    }
    stored.put("manifestSha256",FormWorkspaceService.hash(manifest));
    var originalLease=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"));
    var originalResult=jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id"));
    pcAction(prepared,"resume",resume).andExpect(status().isOk());pcAction(prepared,"resume",resume).andExpect(status().isOk());
    assertThat(jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"))).isEqualTo(originalLease);
    assertThat(jdbc.queryForObject("SELECT prior_result_json FROM automation_action_resume WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(originalResult);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_resume WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT proof_json FROM automation_action_resume WHERE program_id=?",String.class,prepared.program.get("id"))).contains("savedSteps");
  }
  @Test void mrsUploadRequiresCurrentFileBindingAndRejectsRepeatTransmission() throws Exception {
    String origin="https://wins21.recruiter.co.kr",page=origin+"/v1/applicant/resume-form/12?step=2",url="https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/upload/resume?systemResumeItemSn=143";
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",origin+"/career/jobs/9","title","합성 프로토콜","positionName","시험"));
    var prepared=readyProgram();when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","upload","element_ref","e0"),"synthetic"));
    var input=proposalInput(prepared,1);input.put("pageOrigin",origin);input.put("elements",List.of(Map.of("ref","e0","tag","input","type","file","role","","name","성적증명서","accept",List.of(".pdf"),"valuePresent",false)));
    var proposal=body(pcAction(prepared,"suggest",input).andExpect(status().isOk()));var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);var plan=(Map<String,Object>)authorization.get("plan");plan.put("origin",origin);plan.put("pageUrl",page);plan.put("operation","upload");authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    var lease=body(pcAction(prepared,"authorize",authorization).andExpect(status().isOk()));
    var base=fileRequest(prepared,proposal,material,lease,List.of((String)material.get("sha256")),"1".repeat(64));
    var protocol=Map.<String,Object>of("adapter","mrs-step.v1","stage","upload_file","pageUrl",page,"fieldBindingSha256","d".repeat(64));
    pcAction(prepared,"request-authorize",proofInput(base,"POST",url.replace("143","117"),"multipart/form-data","1".repeat(64),500,protocol)).andExpect(status().isUnprocessableContent());
    pcAction(prepared,"request-authorize",proofInput(base,"POST",url,"multipart/form-data","1".repeat(64),500,protocol)).andExpect(status().isOk());
    pcAction(prepared,"request-authorize",proofInput(base,"POST",url,"multipart/form-data","2".repeat(64),500,protocol)).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_FILE_ALREADY_SENT"));
  }
  @Test void transferredFileReadOnlyRecheckPreservesFailedReceiptAndSingleOriginalGrant() throws Exception {
    String origin="https://wins21.recruiter.co.kr",page=origin+"/v1/applicant/resume-form/12?step=2";
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",origin+"/career/jobs/9","title","합성 프로토콜","positionName","시험"));
    var prepared=readyProgram();when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","upload","element_ref","e0"),"synthetic"));
    var input=proposalInput(prepared,1);input.put("pageOrigin",origin);input.put("elements",List.of(Map.of("ref","e0","tag","input","type","file","role","","name","성적증명서","accept",List.of(".pdf"),"valuePresent",false)));
    var proposal=body(pcAction(prepared,"suggest",input).andExpect(status().isOk()));var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);var plan=(Map<String,Object>)authorization.get("plan");plan.put("origin",origin);plan.put("pageUrl",page);plan.put("operation","upload");authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    var lease=body(pcAction(prepared,"authorize",authorization).andExpect(status().isOk()));
    var base=fileRequest(prepared,proposal,material,lease,List.of((String)material.get("sha256")),"1".repeat(64));
    var protocol=Map.<String,Object>of("adapter","mrs-step.v1","stage","upload_file","pageUrl",page,"fieldBindingSha256","c".repeat(64));
    pcAction(prepared,"request-authorize",proofInput(base,"POST","https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/upload/resume?systemResumeItemSn=143","multipart/form-data","1".repeat(64),500,protocol)).andExpect(status().isOk());
    var receipt=baseReceipt(prepared,proposal,material,"upload");receipt.put("status","needs_review");receipt.put("verified",false);receipt.put("uploadCompleteVerified",false);
    receipt.put("writeAttempted",true);receipt.put("errorCode","PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED");
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());stopProgram(prepared,List.of(receipt));
    String original=jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id"));
    var originalLease=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"));
    var resume=resumeInput(prepared,1,List.of(receipt));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PRIOR_ACTION_UNCONFIRMED"));
    var proof=new LinkedHashMap<String,Object>(Map.of("receipt",receipt,"stateSha256","d".repeat(64),"sourceSha256",material.get("sha256"),
        "fileReferenceSha256","a".repeat(64),"fieldBindingSha256","c".repeat(64),"verification","same_live_transferred_file_bytes","writeAttempted",true));
    resume.put("effectRechecks",List.of(proof));
    pcAction(prepared,"resume",resume).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_INVALID"));
    proof.put("writeAttempted",false);proof.put("fieldBindingSha256","b".repeat(64));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EFFECT_RECHECK_CHANGED"));
    proof.put("fieldBindingSha256","c".repeat(64));proof.put("sourceSha256","b".repeat(64));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EFFECT_RECHECK_CHANGED"));
    proof.put("sourceSha256",material.get("sha256"));proof.put("stateSha256","b".repeat(64));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EFFECT_RECHECK_CHANGED"));
    proof.put("stateSha256","d".repeat(64));
    assertThat(jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"))).isEqualTo(originalLease);
    pcAction(prepared,"resume",resume).andExpect(status().isOk());pcAction(prepared,"resume",resume).andExpect(status().isOk());
    var expectedLease=new LinkedHashMap<>(originalLease);expectedLease.put("state","verified");
    var resumedLease=jdbc.queryForMap("SELECT * FROM automation_action_lease WHERE id=?",lease.get("leaseId"));
    assertThat(resumedLease).isEqualTo(expectedLease);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_resume WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    var resumeRow=jdbc.queryForMap("SELECT * FROM automation_action_resume WHERE program_id=?",prepared.program.get("id"));
    assertThat(resumeRow.get("prior_result_json")).isEqualTo(original);
    var savedProof=FormObservationValidator.read((String)resumeRow.get("proof_json"));var savedRecheck=(Map<?,?>)((List<?>)savedProof.get("effectRechecks")).getFirst();
    assertThat(savedRecheck.get("receipt")).isEqualTo(receipt);assertThat(savedRecheck.get("verification")).isEqualTo("same_live_transferred_file_bytes");
    assertThat(savedRecheck.get("writeAttempted")).isEqualTo(false);
    assertThat(WebActionReadbackScope.applied(origin,List.of(resumedLease),List.of(resumeRow))).containsExactly(resumedLease);
  }
  @Test void reusedFileReadOnlyRecheckResumesWithoutChangingFailedReceiptOrIssuingAnotherUpload() throws Exception {
    String origin="https://wins21.recruiter.co.kr",page=origin+"/v1/applicant/resume-form/12?step=1";
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",origin+"/career/jobs/9","title","합성 프로토콜","positionName","시험"));
    var prepared=readyProgram();when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","upload","element_ref","e0"),"synthetic"));
    var input=proposalInput(prepared,1);input.put("pageOrigin",origin);input.put("elements",List.of(Map.of("ref","e0","tag","input","type","file","role","","name","성적증명서","accept",List.of(".pdf"),"valuePresent",false)));
    var proposal=body(pcAction(prepared,"suggest",input).andExpect(status().isOk()));var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);var plan=(Map<String,Object>)authorization.get("plan");plan.put("origin",origin);plan.put("pageUrl",page);plan.put("operation","upload");authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","upload");receipt.put("status","needs_review");receipt.put("verified",true);receipt.put("uploadCompleteVerified",true);receipt.put("submissionAuthorized",false);
    receipt.put("afterStateSha256","d".repeat(64));receipt.put("errorCode","PC_GENERIC_REQUEST_BLOCKED_OR_EXPIRED");
    receipt.put("protocolUpload",Map.of("reusedReference",true,"externalUploadRequests",0,"referenceSha256","a".repeat(64),"sourceSha256",material.get("sha256"),"inputSourceSha256",material.get("sha256")));
    receipt.put("networkFailure",Map.of("blockedReasons",List.of("PC_LOGIN_EXPIRED"),"ended",false,"expired",false,"browserPending",0,"pendingRequests",0,"blockedExternalRequests",0,"blockedAuthenticationRequests",0));
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());stopProgram(prepared,List.of(receipt));
    String original=jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id"));
    var resume=resumeInput(prepared,1,List.of(receipt));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PRIOR_ACTION_UNCONFIRMED"));
    var proof=new LinkedHashMap<String,Object>(Map.of("receipt",receipt,"stateSha256","d".repeat(64),"sourceSha256",material.get("sha256"),"fileReferenceSha256","a".repeat(64),"verification","same_live_file_bytes","writeAttempted",false));
    resume.put("effectRechecks",List.of(proof));proof.put("fileReferenceSha256","b".repeat(64));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EFFECT_RECHECK_CHANGED"));
    assertThat(jdbc.queryForObject("SELECT state FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("needs_review");
    proof.put("fileReferenceSha256","a".repeat(64));pcAction(prepared,"resume",resume).andExpect(status().isOk());
    pcAction(prepared,"resume",resume).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT result_hash FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(FormWorkspaceService.hash(receipt));
    assertThat(jdbc.queryForObject("SELECT state FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("verified");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_resume WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT prior_result_json FROM automation_action_resume WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(original);
    assertThat(jdbc.queryForObject("SELECT proof_json FROM automation_action_resume WHERE program_id=?",String.class,prepared.program.get("id"))).contains("effectRechecks","needs_review","same_live_file_bytes");
  }
  @Test void selectedValueReadOnlyRecheckPreservesOriginalFailureAndDoesNotRepeatInput() throws Exception {
    String origin="https://wins21.recruiter.co.kr",page=origin+"/v1/applicant/resume-form/12?step=2",scope="a".repeat(64);
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",origin+"/career/jobs/9","title","합성 프로토콜","positionName","시험"));
    var prepared=readyEducationProgram("school","합성 학교");
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","fill","element_ref","e0"),"synthetic"));
    var input=proposalInput(prepared,1);input.put("pageOrigin",origin);
    var proposal=body(pcAction(prepared,"suggest",input).andExpect(status().isOk()));var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);var plan=(Map<String,Object>)authorization.get("plan");
    plan.put("origin",origin);plan.put("pageUrl",page);plan.put("sourceScopeKey",scope);authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","fill");receipt.put("status","needs_review");receipt.put("submissionAuthorized",false);receipt.put("writeAttempted",true);
    receipt.put("errorCode","PC_EXACT_FILL_MISMATCH");receipt.put("sourceScopeKey",scope);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());stopProgram(prepared,List.of(receipt));
    String original=jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id"));
    var resume=resumeInput(prepared,1,List.of(receipt));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PRIOR_ACTION_UNCONFIRMED"));
    var proof=new LinkedHashMap<String,Object>(Map.of("receipt",receipt,"stateSha256","d".repeat(64),"sourceSha256",material.get("sha256"),"fieldBindingSha256","a".repeat(64),"verification","same_live_selected_value","writeAttempted",true));
    resume.put("effectRechecks",List.of(proof));
    pcAction(prepared,"resume",resume).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_INVALID"));
    proof.put("writeAttempted",false);proof.put("sourceSha256","b".repeat(64));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EFFECT_RECHECK_CHANGED"));
    proof.put("sourceSha256",material.get("sha256"));pcAction(prepared,"resume",resume).andExpect(status().isOk());pcAction(prepared,"resume",resume).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT result_hash FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(FormWorkspaceService.hash(receipt));
    assertThat(jdbc.queryForObject("SELECT state FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("verified");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT prior_result_json FROM automation_action_resume WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(original);
  }
  @Test void dropdownReadOnlyRecheckPreservesUnconfirmedSelection() throws Exception {
    String origin="https://wins21.recruiter.co.kr",page=origin+"/v1/applicant/resume-form/12?step=2",scope="a".repeat(64);
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",origin+"/career/jobs/9","title","합성 프로토콜","positionName","시험"));
    var prepared=readyEducationProgram("school","합성 학교");
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action","select","element_ref","e0"),"synthetic"));
    var input=proposalInput(prepared,1);input.put("pageOrigin",origin);input.put("elements",List.of(Map.of("ref","e0","tag","button","role","combobox","name","학교 소재지","valuePresent",false)));
    var proposal=body(pcAction(prepared,"suggest",input).andExpect(status().isOk()));var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);var plan=(Map<String,Object>)authorization.get("plan");
    plan.put("operation","select");plan.put("origin",origin);plan.put("pageUrl",page);plan.put("sourceScopeKey",scope);authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action","select");receipt.put("status","needs_review");receipt.put("submissionAuthorized",false);receipt.put("writeAttempted",true);
    receipt.put("errorCode","PC_GENERIC_ACTION_UNCONFIRMED");receipt.put("sourceScopeKey",scope);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());stopProgram(prepared,List.of(receipt));
    String original=jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id"));
    var resume=resumeInput(prepared,1,List.of(receipt));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PRIOR_ACTION_UNCONFIRMED"));
    var proof=new LinkedHashMap<String,Object>(Map.of("receipt",receipt,"stateSha256","d".repeat(64),"sourceSha256",material.get("sha256"),"fieldBindingSha256","a".repeat(64),"verification","same_live_selected_value","writeAttempted",true));
    resume.put("effectRechecks",List.of(proof));
    pcAction(prepared,"resume",resume).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_INVALID"));
    proof.put("writeAttempted",false);proof.put("sourceSha256","b".repeat(64));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EFFECT_RECHECK_CHANGED"));
    proof.put("sourceSha256",material.get("sha256"));pcAction(prepared,"resume",resume).andExpect(status().isOk());pcAction(prepared,"resume",resume).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT result_hash FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(FormWorkspaceService.hash(receipt));
    assertThat(jdbc.queryForObject("SELECT state FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("verified");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT prior_result_json FROM automation_action_resume WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(original);
  }
  @Test void rejectedDropdownRecheckKeepsEmptyStateAndOriginalFailure() throws Exception {
    rejectedSelectionRecheck("select","PC_INPUT_OPTION_REQUIRES_REVIEW");
  }
  @Test void uncommittedSearchRecheckKeepsEmptyStateAndOriginalFailure() throws Exception {
    rejectedSelectionRecheck("fill","PC_INPUT_SEARCH_REQUIRES_REVIEW");
  }
  @Test void invalidNumericValueRecheckKeepsEmptyStateAndOriginalFailure() throws Exception {
    rejectedSelectionRecheck("fill","PC_INPUT_NUMBER_INVALID","same_live_rejected_value");
  }
  private void rejectedSelectionRecheck(String action,String error) throws Exception {
    rejectedSelectionRecheck(action,error,"same_live_rejected_option");
  }
  private void rejectedSelectionRecheck(String action,String error,String verification) throws Exception {
    String origin="https://wins21.recruiter.co.kr",page=origin+"/v1/applicant/resume-form/12?step=2",scope="a".repeat(64);
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl",origin+"/career/jobs/9","title","합성 프로토콜","positionName","시험"));
    var prepared=readyEducationProgram("school","합성 학교");
    when(gateway.suggestAction(any(),anyString())).thenReturn(new FormWorkspaceGateway.ActionSuggestion(Map.of("action",action,"element_ref","e0"),"synthetic"));
    var input=proposalInput(prepared,1);input.put("pageOrigin",origin);input.put("elements",List.of(Map.of("ref","e0","tag",action.equals("fill")?"input":"button","role","combobox","name","학교 소재지","valuePresent",false)));
    var proposal=body(pcAction(prepared,"suggest",input).andExpect(status().isOk()));var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);var plan=(Map<String,Object>)authorization.get("plan");
    plan.put("operation",action);plan.put("origin",origin);plan.put("pageUrl",page);plan.put("sourceScopeKey",scope);authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    pcAction(prepared,"authorize",authorization).andExpect(status().isOk());
    var receipt=new LinkedHashMap<String,Object>();receipt.put("operationId","f".repeat(64));receipt.put("ownerId","1");receipt.put("jobId",prepared.job.get("id"));
    receipt.put("pageRevision",proposal.get("pageRevision"));receipt.put("elementRef","e0");receipt.put("materialRef",material.get("materialRef"));receipt.put("sourceSha256",material.get("sha256"));
    receipt.put("action",action);receipt.put("status","needs_review");receipt.put("submissionAuthorized",false);receipt.put("writeAttempted",true);
    receipt.put("errorCode",error);receipt.put("sourceScopeKey",scope);
    var ack=deviceBody(prepared);ack.put("receipt",receipt);pcAction(prepared,"receipt",ack).andExpect(status().isOk());stopProgram(prepared,List.of(receipt));
    String original=jdbc.queryForObject("SELECT result_json FROM automation_input_job WHERE id=?",String.class,prepared.job.get("id"));
    var resume=resumeInput(prepared,1,List.of(receipt));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_PRIOR_ACTION_UNCONFIRMED"));
    var proof=new LinkedHashMap<String,Object>(Map.of("receipt",receipt,"stateSha256","d".repeat(64),"sourceSha256",material.get("sha256"),"fieldBindingSha256","a".repeat(64),"verification",verification,"writeAttempted",true));
    resume.put("effectRechecks",List.of(proof));
    pcAction(prepared,"resume",resume).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_INVALID"));
    proof.put("writeAttempted",false);proof.put("sourceSha256","b".repeat(64));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EFFECT_RECHECK_CHANGED"));
    proof.put("sourceSha256",material.get("sha256"));
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EFFECT_RECHECK_CHANGED"));
    String empty=FormWorkspaceService.hash("");proof.put("stateSha256",empty);
    proof.put("verification",verification.equals("same_live_rejected_value")?"same_live_rejected_option":"same_live_rejected_value");
    pcAction(prepared,"resume",resume).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_EFFECT_RECHECK_CHANGED"));
    proof.put("verification",verification);
    var values=(List<Map<String,Object>>)resume.get("verifiedOperations");var value=new LinkedHashMap<String,Object>(values.getFirst());value.put("stateSha256",empty);resume.put("verifiedOperations",List.of(value));
    pcAction(prepared,"resume",resume).andExpect(status().isOk());pcAction(prepared,"resume",resume).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT result_hash FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(FormWorkspaceService.hash(receipt));
    assertThat(jdbc.queryForObject("SELECT state FROM automation_action_lease WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo("verified");
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_action_lease WHERE program_id=?",Integer.class,prepared.program.get("id"))).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT prior_result_json FROM automation_action_resume WHERE program_id=?",String.class,prepared.program.get("id"))).isEqualTo(original);
  }
  @Test void programNetworkLeaseBindsVerifiedRequestOnceAndStoresNoRawUrl() throws Exception {
    var prepared=readyEducationProgram("school","합성 학교");var proposal=proposal(prepared,1);var material=resolve(prepared,proposal);
    var authorization=authorization(prepared,proposal,material);var plan=(Map<String,Object>)authorization.get("plan");plan.put("sourceScopeKey","d".repeat(64));
    authorization.put("requestSha256",FormWorkspaceService.hash(plan));
    var grant=body(pcAction(prepared,"authorize",authorization).andExpect(status().isOk()));
    var request=new LinkedHashMap<String,Object>();request.put("method","POST");request.put("url","https://careers.example.com/api/form/value?private-marker=1");
    request.put("bodySha256","a".repeat(64));request.put("sizeBytes",80);request.put("contentType","application/json");
    var proof=new LinkedHashMap<String,Object>();proof.put("verifier","generic-request.v1");proof.put("effect","field_update");proof.put("elementRef","e0");
    proof.put("sourceSha256",material.get("sha256"));proof.put("materialHashes",List.of(material.get("sha256")));
    proof.put("originalPreserved",true);proof.put("finalSubmission",false);proof.put("draftIntentVerified",false);
    proof.put("proofSha256",FormWorkspaceService.hash(Map.of("request",request,"proof",new LinkedHashMap<>(proof))));
    var input=deviceBody(prepared);input.put("leaseId",grant.get("leaseId"));input.put("operationId","f".repeat(64));
    for(String key:List.of("sequence","siteSessionId","observationHash","pageRevision"))input.put(key,proposal.get(key));
    input.put("request",request);input.put("proof",proof);
    pcAction(prepared,"request-authorize",input).andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1)).andExpect(jsonPath("$.bodySha256").value("a".repeat(64)));
    pcAction(prepared,"request-authorize",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_ALREADY_GRANTED"));
    assertThat(jdbc.queryForObject("SELECT request_grants_json FROM automation_action_lease WHERE id=?",String.class,grant.get("leaseId"))).doesNotContain("private-marker","careers.example.com");
    var source=FormObservationValidator.read(jdbc.queryForObject("SELECT request_grants_json FROM automation_action_lease WHERE id=?",String.class,grant.get("leaseId")));
    assertThat(source).containsEntry("sourceScopeKey","d".repeat(64)).containsEntry("sourceRecordRef",material.get("sourceRecordRef"));
    request.put("bodySha256","b".repeat(64));pcAction(prepared,"request-authorize",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_REQUEST_PROOF_INVALID"));
    request.put("url","https://another.example.com/upload");pcAction(prepared,"request-authorize",input).andExpect(status().isUnprocessableContent());
    request.put("url","https://careers.example.com/finalize");pcAction(prepared,"request-authorize",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("WEB_ACTION_SUBMISSION_FORBIDDEN"));
    proof.put("finalSubmission",true);pcAction(prepared,"request-authorize",input).andExpect(status().isUnprocessableContent());
  }
  @Test void revokingDeviceRevokesActiveProgramAndCancelsRecheck() throws Exception {
    var stopped=readyProgram();var proposal=proposal(stopped,1);var material=resolve(stopped,proposal);
    pcAction(stopped,"authorize",authorization(stopped,proposal,material)).andExpect(status().isOk());jobs.cancel(1,(String)stopped.job.get("id"),"1");
    var recheck=requestRecheck(stopped);var running=readyProgram();
    pc.revoke(1,(String)device.get("deviceId"));
    assertThat(jdbc.queryForObject("SELECT state FROM automation_action_recheck WHERE id=?",String.class,recheck.get("id"))).isEqualTo("cancelled");
    assertThat(jdbc.queryForObject("SELECT state FROM automation_input_job WHERE id=?",String.class,running.job.get("id"))).isEqualTo("expired");
    // 해제 뒤에는 자동 입력 승인이 살아 있는 것으로 보이지 않는다.
    mvc.perform(get("/api/v1/automation-input/jobs/"+running.job.get("id")+"/action-program").with(owner(1))).andExpect(status().isOk())
        .andExpect(jsonPath("$.state").value("revoked")).andExpect(jsonPath("$.inputAuthorized").value(false));
    pcAction(running,"authorize",authorization(running,proposal,material)).andExpect(status().isUnauthorized());
    agent(device,"action-rechecks/claim",Map.of()).andExpect(status().isUnauthorized());
  }
}
