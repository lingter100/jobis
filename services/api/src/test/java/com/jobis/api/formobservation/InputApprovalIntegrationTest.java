package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:input-approval;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none","spring.sql.init.mode=always","FORM_WORKSPACE_ENABLED=true",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-material-test-schema.sql,classpath:cover-letter-test-schema.sql,classpath:application-profile-test-schema.sql,classpath:input-approval-test-schema.sql"})
class InputApprovalIntegrationTest extends MaterialPreviewIntegrationTest {
  @Autowired PcQuestionService pc;
  Map<String,Object> device;
  @Override @BeforeEach void setup() {
    PcDeviceWorkTables.ensure(jdbc);
    for(var table:List.of("automation_input_approval","automation_input_observation","pc_question_job","pc_question_device"))jdbc.update("DELETE FROM "+table);
    super.setup();device=pc.begin("시험 PC","127.0.0.1");pc.approve(1,(String)device.get("connectionCode"));
  }
  String path(Map<String,Object> device,String suffix) { return "/api/v1/pc-question-agent/devices/"+device.get("deviceId")+"/input/"+suffix; }
  ResultActions agent(Map<String,Object> d,String suffix,Object input) throws Exception {
    return mvc.perform(post(path(d,suffix)).header("Authorization","Bearer "+d.get("credential")).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input)));
  }
  Map<String,Object> body(ResultActions response) throws Exception { return json.readValue(response.andReturn().getResponse().getContentAsByteArray(),Map.class); }
  Map<String,Object> textField() { return Map.of("ref","question_1","kind","TEXT","label","질문","required",true,"maxLength",100,"lengthUnit","UTF16","accept",List.of()); }
  Map<String,Object> fileField() { return Map.of("ref","proof_1","kind","FILE","label","성적증명서","required",true,"filePurpose","TRANSCRIPT","accept",List.of(".pdf"),"maxBytes",10000); }
  Map<String,Object> observationInput() { return new HashMap<>(Map.of("id",UUID.randomUUID().toString(),"expectedOwnerId","1","postingId","p","positionId","j",
      "pageUrl","https://careers.example.com/apply/step2","siteSessionId",UUID.randomUUID().toString(),"pageRevision","b".repeat(64),"fields",List.of(textField(),fileField()))); }
  Map<String,Object> observe() throws Exception { return body(agent(device,"observations",observationInput()).andExpect(status().isOk())); }
  Map<String,Object> grantInput(Map<String,Object> obs) throws Exception {
    var preview=body(preview(input(),1).andExpect(status().isOk()));
    return new HashMap<>(Map.of("id",UUID.randomUUID().toString(),"expectedOwnerId","1","observationId",obs.get("id"),"observationHash",obs.get("observationHash"),
        "previewHash",preview.get("previewHash"),"selection",input(),"bindings",List.of(Map.of("fieldRef","question_1","materialRef","answer:"+document+":"+answer),Map.of("fieldRef","proof_1","materialRef","file:"+material))));
  }
  ResultActions approve(Map<String,Object> input,long owner) throws Exception { return mvc.perform(post("/api/v1/automation-input/approvals").with(owner(owner)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))); }
  Map<String,Object> resolution(Map<String,Object> obs,String field) {
    var input=(Map<?,?>)obs.get("observation");return new HashMap<>(Map.of("observationHash",obs.get("observationHash"),"siteSessionId",input.get("siteSessionId"),"pageRevision",input.get("pageRevision"),"fieldRef",field));
  }
  @Test void navigationApprovalRequiresOneObservedNextAndDoesNotAuthorizeSubmit() throws Exception {
    var input=observationInput();var next=Map.of("ref","next0","action","NEXT","label","다음");
    input.put("controls",List.of(next));var obs=body(agent(device,"observations",input).andExpect(status().isOk()));
    var grant=grantInput(obs);grant.put("navigationRef","missing");
    approve(grant,1).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_NAVIGATION_REQUIRES_REVIEW"));
    grant.put("navigationRef","next0");approve(grant,1).andExpect(status().isOk()).andExpect(jsonPath("$.approval.navigationRef").value("next0")).andExpect(jsonPath("$.submissionAuthorized").value(false));
    input.put("id",UUID.randomUUID().toString());input.put("controls",List.of(next,Map.of("ref","next1","action","NEXT","label","Next")));
    obs=body(agent(device,"observations",input).andExpect(status().isOk()));grant=grantInput(obs);grant.put("navigationRef","next0");approve(grant,1).andExpect(status().isUnprocessableContent());
    input.put("id",UUID.randomUUID().toString());input.put("controls",List.of(Map.of("ref","next0","action","SUBMIT","label","다음")));
    agent(device,"observations",input).andExpect(status().isBadRequest());
    input.put("controls",List.of(Map.of("ref","question_1","action","NEXT","label","다음")));
    agent(device,"observations",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DUPLICATE_CONTROL_REF"));
  }
  @Test void approvedFieldResolvesExactOriginalAndStoresOnlyReferences() throws Exception {
    var obs=observe();var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk()).andExpect(jsonPath("$.submissionAuthorized").value(false));
    agent(device,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"question_1")).andExpect(status().isOk())
        .andExpect(jsonPath("$.material.text").value("  한글\r\n원문 😀  ")).andExpect(jsonPath("$.submissionAuthorized").value(false));
    assertThat(jdbc.queryForObject("SELECT payload FROM automation_input_approval WHERE id=?",String.class,grant.get("id"))).doesNotContain("한글","storage_key","not-returned","credential");
    assertThat(jdbc.queryForObject("SELECT payload FROM automation_input_observation WHERE id=?",String.class,obs.get("id"))).doesNotContain("한글","credential");
    agent(device,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"another_field")).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("INPUT_FIELD_NOT_APPROVED"));
  }
  @Test void deviceCredentialAndWebCsrfRemainSeparate() throws Exception {
    mvc.perform(post(path(device,"observations")).with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(observationInput()))).andExpect(status().isUnauthorized());
    var obs=observe();var grant=grantInput(obs);
    mvc.perform(post("/api/v1/automation-input/approvals").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(grant))).andExpect(status().isForbidden());
    approve(grant,2).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ACCOUNT_CHANGED"));
    mvc.perform(get("/api/v1/automation-input/observations/"+obs.get("id")).with(owner(2))).andExpect(status().isNotFound());
    var pending=pc.begin("미연결 PC","other");agent(pending,"observations",observationInput()).andExpect(status().isUnauthorized());
  }
  @Test void otherPairedDeviceAndChangedBrowserContextAreRejected() throws Exception {
    var obs=observe();var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());
    var another=pc.begin("다른 PC","other");pc.approve(1,(String)another.get("connectionCode"));
    agent(another,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"question_1")).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("INPUT_DEVICE_MISMATCH"));
    for(String key:List.of("observationHash","pageRevision","siteSessionId")) {
      var r=resolution(obs,"question_1");r.put(key,key.equals("siteSessionId")?UUID.randomUUID().toString():"c".repeat(64));
      agent(device,"approvals/"+grant.get("id")+"/resolve",r).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_PAGE_CHANGED"));
    }
  }
  @Test void revisionsAndDeletionInvalidatePreviouslyApprovedMaterials() throws Exception {
    var obs=observe();var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());String route="approvals/"+grant.get("id")+"/resolve";
    jdbc.update("UPDATE cover_letter SET revision=3 WHERE id=?",document);
    agent(device,route,resolution(obs,"question_1")).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
    jdbc.update("UPDATE cover_letter SET revision=2 WHERE id=?",document);jdbc.update("UPDATE career_material SET revision=4 WHERE id=?",material);
    agent(device,route,resolution(obs,"proof_1")).andExpect(status().isConflict());
    jdbc.update("UPDATE career_material SET revision=3,deleted_at=CURRENT_TIMESTAMP WHERE id=?",material);
    agent(device,route,resolution(obs,"proof_1")).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_DELETED"));
  }
  @Test void revokedApprovalCannotBeRecreatedByRetry() throws Exception {
    var obs=observe();var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());approve(grant,1).andExpect(status().isOk());
    mvc.perform(delete("/api/v1/automation-input/approvals/"+grant.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isOk());
    approve(grant,1).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_APPROVAL_INACTIVE"));
    agent(device,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"question_1")).andExpect(status().isConflict());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_approval",Integer.class)).isEqualTo(1);
  }
  @Test void deviceRevocationAndExpiryBlockMaterialDelivery() throws Exception {
    var obs=observe();var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());String route="approvals/"+grant.get("id")+"/resolve";
    jdbc.update("UPDATE automation_input_approval SET expires_at=? WHERE id=?",Timestamp.from(Instant.now().minusSeconds(1)),grant.get("id"));
    agent(device,route,resolution(obs,"question_1")).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_APPROVAL_INACTIVE"));
    pc.revoke(1,(String)device.get("deviceId"));
    agent(device,route,resolution(obs,"question_1")).andExpect(status().isUnauthorized());
  }
  @Test void sourceTargetChangeBlocksOldApproval() throws Exception {
    var obs=observe();var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl","https://careers.example.com/new"));
    agent(device,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"question_1")).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SOURCE_POSITION_CHANGED"));
  }
  @Test void wrongFilePurposeTypeSizeAndTextToFileNeverBecomeGrants() throws Exception {
    for(String failure:List.of("FILE_PURPOSE_MISMATCH","FILE_TYPE_MISMATCH","FILE_SIZE_EXCEEDED","FILE_PURPOSE_UNCONFIRMED","INPUT_MATERIAL_KIND_MISMATCH")) {
      var field=new HashMap<>(fileField());
      switch(failure) { case "FILE_PURPOSE_MISMATCH" -> field.put("filePurpose","GRADUATION");case "FILE_TYPE_MISMATCH" -> field.put("accept",List.of("image/*"));case "FILE_SIZE_EXCEEDED" -> field.put("maxBytes",1);case "FILE_PURPOSE_UNCONFIRMED" -> field.remove("filePurpose");default -> {} }
      var observation=observationInput();observation.put("fields",List.of(textField(),field));var obs=body(agent(device,"observations",observation).andExpect(status().isOk()));var grant=grantInput(obs);
      if(failure.equals("INPUT_MATERIAL_KIND_MISMATCH"))grant.put("bindings",List.of(Map.of("fieldRef","proof_1","materialRef","answer:"+document+":"+answer)));
      approve(grant,1).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value(failure));
    }
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_approval",Integer.class)).isZero();
  }
  @Test void applicationDocumentPurposesCannotSubstituteForEachOther() throws Exception {
    for(String purpose:List.of("RESUME","CAREER_STATEMENT","COVER_LETTER")) {
      jdbc.update("UPDATE career_material SET category=? WHERE id=?",purpose,material);
      var field=new HashMap<>(fileField());field.put("filePurpose",purpose);
      var observation=observationInput();observation.put("fields",List.of(textField(),field));
      var obs=body(agent(device,"observations",observation).andExpect(status().isOk()));
      var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());
      agent(device,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"proof_1"))
          .andExpect(status().isOk()).andExpect(jsonPath("$.material.purpose").value(purpose));
      field.put("filePurpose",purpose.equals("RESUME")?"CAREER_STATEMENT":"RESUME");
      observation.put("id",UUID.randomUUID().toString());
      var mismatch=body(agent(device,"observations",observation).andExpect(status().isOk()));
      approve(grantInput(mismatch),1).andExpect(status().isUnprocessableContent())
          .andExpect(jsonPath("$.code").value("FILE_PURPOSE_MISMATCH"));
    }
  }
  @Test void selectedProfileFieldUsesExactOwnVersionAndBecomesInvalidAfterEdit() throws Exception {
    String rowId=UUID.randomUUID().toString();
    var row=Map.of("id",rowId,"kind","EMPLOYMENT","title","경력 1","values",Map.of("company","  합성회사 😀  ","duties","선택 안 한 업무 원문"));
    var profile=new HashMap<String,Object>(Map.of("expectedOwnerId","1","revision",0,"rows",List.of(row)));
    mvc.perform(put("/api/v1/application-profile").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(profile))).andExpect(status().isOk());
    var selection=new HashMap<>(input());selection.put("answers",List.of());selection.put("files",List.of());
    selection.put("profile",List.of(Map.of("rowId",rowId,"fieldKey","company","revision",1)));
    var preview=body(preview(selection,1).andExpect(status().isOk()).andExpect(jsonPath("$.materials.length()").value(1)).andExpect(jsonPath("$.materials[0].text").value("  합성회사 😀  ")));
    assertThat(json.writeValueAsString(preview)).doesNotContain("선택 안 한 업무 원문");
    var obs=observe();var grant=grantInput(obs);grant.put("selection",selection);grant.put("previewHash",preview.get("previewHash"));
    grant.put("bindings",List.of(Map.of("fieldRef","question_1","materialRef","profile:"+rowId+":company")));
    approve(grant,1).andExpect(status().isOk());
    agent(device,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"question_1")).andExpect(status().isOk())
        .andExpect(jsonPath("$.material.kind").value("profile")).andExpect(jsonPath("$.material.text").value("  합성회사 😀  "));
    profile.put("revision",1);profile.put("rows",List.of());
    mvc.perform(put("/api/v1/application-profile").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(profile))).andExpect(status().isOk());
    agent(device,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"question_1")).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
  }
  @Test void selectRequiresOneActiveExactProfileValueAndReportsNewCoverage() throws Exception {
    String rowId=UUID.randomUUID().toString();
    var rows=List.of(Map.of("id",rowId,"kind","EDUCATION","title","학교1","values",Map.of("graduationStatus","졸업")));
    jdbc.update("INSERT INTO application_profile(member_id,revision,rows_enc,updated_at) VALUES(1,1,?,CURRENT_TIMESTAMP)",cipher.encrypt(json.writeValueAsString(rows)));
    var selection=new HashMap<>(input());selection.put("answers",List.of());selection.put("files",List.of());selection.put("profile",List.of(Map.of("rowId",rowId,"fieldKey","graduationStatus","revision",1)));
    var preview=body(preview(selection,1).andExpect(status().isOk()));
    for(String kind:List.of("SELECT","RADIO")) for(int mode=0;mode<4;mode++) {
      var options=new ArrayList<Map<String,Object>>();options.add(Map.of("ref","o0","label",mode==3?"졸업예정":"졸업","disabled",mode==2));
      if(mode==1)options.add(Map.of("ref","o1","label","졸업","disabled",false));
      var observation=observationInput();observation.put("fields",List.of(Map.of("ref","status","kind",kind,"label","졸업 상태","required",true,"accept",List.of(),"options",options)));
      var obs=body(agent(device,"observations",observation).andExpect(status().isOk()).andExpect(jsonPath("$.coverage").value("visible_supported_fields.v2")));
      var grant=grantInput(obs);grant.put("selection",selection);grant.put("previewHash",preview.get("previewHash"));grant.put("bindings",List.of(Map.of("fieldRef","status","materialRef","profile:"+rowId+":graduationStatus")));
      if(mode==0) {
        approve(grant,1).andExpect(status().isOk());
        agent(device,"approvals/"+grant.get("id")+"/resolve",resolution(obs,"status")).andExpect(status().isOk()).andExpect(jsonPath("$.material.text").value("졸업"));
        grant.put("id",UUID.randomUUID().toString());grant.put("selection",input());grant.put("previewHash",body(preview(input(),1)).get("previewHash"));grant.put("bindings",List.of(Map.of("fieldRef","status","materialRef","answer:"+document+":"+answer)));
        approve(grant,1).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_MATERIAL_KIND_MISMATCH"));
      } else approve(grant,1).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_OPTION_REQUIRES_REVIEW"));
    }
  }
  @Test void lengthUnitsCountOriginalWithoutTrimmingOrShortening() throws Exception {
    String text="  한글\r\n원문 😀  ";
    for(var unit:List.of("UTF16","CODE_POINT","UTF8_BYTE")) {
      int count=unit.equals("UTF16")?text.length():unit.equals("CODE_POINT")?text.codePointCount(0,text.length()):text.getBytes(java.nio.charset.StandardCharsets.UTF_8).length;
      for(int limit:new int[]{count-1,count}) {
        var field=new HashMap<>(textField());field.put("lengthUnit",unit);field.put("maxLength",limit);var observation=observationInput();observation.put("fields",List.of(field,fileField()));
        var obs=body(agent(device,"observations",observation).andExpect(status().isOk()));var grant=grantInput(obs);
        if(limit<count)approve(grant,1).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("ANSWER_LENGTH_EXCEEDED"));else approve(grant,1).andExpect(status().isOk());
      }
    }
  }
  @Test void observationRetryDoesNotExtendLifeAndChangedPayloadConflicts() throws Exception {
    var input=observationInput();var first=body(agent(device,"observations",input).andExpect(status().isOk()));
    var second=body(agent(device,"observations",input).andExpect(status().isOk()));assertThat(second.get("expiresAt")).isEqualTo(first.get("expiresAt"));
    input.put("pageRevision","d".repeat(64));agent(device,"observations",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_OBSERVATION_CONFLICT"));
    input.put("pageRevision","b".repeat(64));jdbc.update("UPDATE automation_input_observation SET expires_at=? WHERE id=?",Timestamp.from(Instant.now().minusSeconds(1)),first.get("id"));
    agent(device,"observations",input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INPUT_OBSERVATION_EXPIRED"));
  }
  @Test void invalidConstraintsAndCrossOriginObservationAreRejected() throws Exception {
    var input=observationInput();input.put("pageUrl","https://other.example.com/apply");agent(device,"observations",input).andExpect(status().isUnprocessableContent());
    input=observationInput();input.put("fields",List.of(textField(),textField()));agent(device,"observations",input).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("DUPLICATE_FIELD_REF"));
    var field=new HashMap<>(textField());field.remove("lengthUnit");input.put("fields",List.of(field));agent(device,"observations",input).andExpect(status().isUnprocessableContent());
    input.put("fields",List.of(Map.of("ref","bad","kind","SUBMIT","label","제출","accept",List.of())));agent(device,"observations",input).andExpect(status().isBadRequest());
  }
  @Test void physicalDeviceDeletionCascadesObservationsAndApprovals() throws Exception {
    var obs=observe();approve(grantInput(obs),1).andExpect(status().isOk());
    jdbc.update("DELETE FROM pc_question_device WHERE device_id=?",device.get("deviceId"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_observation",Integer.class)).isZero();
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_approval",Integer.class)).isZero();
  }
  @Test void unapprovedOrTextFieldCannotDownloadAFile() throws Exception {
    var obs=observe();var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());
    agent(device,"approvals/"+grant.get("id")+"/file",resolution(obs,"question_1")).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("INPUT_MATERIAL_KIND_MISMATCH"));
    agent(device,"approvals/"+grant.get("id")+"/file",resolution(obs,"unapproved")).andExpect(status().isForbidden());
  }
  @Test void activeApprovalListCanRecoverAfterReloadAndIsPrivate() throws Exception {
    var obs=observe();var grant=grantInput(obs);approve(grant,1).andExpect(status().isOk());
    mvc.perform(get("/api/v1/automation-input/approvals").with(owner(1))).andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(grant.get("id"))).andExpect(jsonPath("$[0].approval.selection.expectedOwnerId").value("1"));
    mvc.perform(get("/api/v1/automation-input/approvals").with(owner(2))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(delete("/api/v1/automation-input/approvals/"+grant.get("id")+"?expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isOk());
    mvc.perform(get("/api/v1/automation-input/approvals").with(owner(1))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
  }
}
