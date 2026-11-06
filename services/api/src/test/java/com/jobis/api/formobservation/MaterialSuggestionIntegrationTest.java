package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

class MaterialSuggestionIntegrationTest extends InputApprovalIntegrationTest {
  Map<String,Object> observedModel() throws Exception {
    var input=observationInput();var text=new HashMap<>(textField());text.put("controlType","TEXTAREA");
    input.put("fields",List.of(text,fileField()));return body(agent(device,"observations",input).andExpect(status().isOk()));
  }
  Map<String,Object> suggestion(Map<String,Object> obs) throws Exception {
    var grant=grantInput(obs);return new HashMap<>(Map.of("expectedOwnerId","1","observationId",obs.get("id"),
        "observationHash",obs.get("observationHash"),"previewHash",grant.get("previewHash"),"selection",grant.get("selection"),"fieldRefs",List.of("question_1","proof_1")));
  }
  ResultActions suggest(Map<String,Object> input) throws Exception {
    return mvc.perform(post("/api/v1/automation-input/suggestions").with(owner(1)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input)));
  }
  Map<String,Object> modelResponse(String field,Object selected) {
    var item=new HashMap<String,Object>();item.put("field_ref",field);item.put("material_ref",selected);
    return Map.of("contract_version","material-match.v1","model_ref","synthetic-not-model","suggestions",List.of(item));
  }
  @Test void suggestionUsesOnlyDescriptionsAndTemporaryRefsWithoutGrantingExecution() throws Exception {
    var input=suggestion(observedModel());input.put("fieldRefs",List.of("question_1"));
    when(gateway.suggestMaterials(any())).thenAnswer(call->{
      String request=json.writeValueAsString(call.getArgument(0));
      assertThat(request).contains("질문","textarea","r0","q0").doesNotContain("한글","storage_key","not-returned",document,answer,material,file,"expectedOwnerId","sha256");
      return modelResponse("q0","r0");
    });
    suggest(input).andExpect(status().isOk()).andExpect(jsonPath("$.inputAuthorized").value(false))
        .andExpect(jsonPath("$.submissionAuthorized").value(false)).andExpect(jsonPath("$.suggestions[0].materialRef").value("answer:"+document+":"+answer));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_approval",Integer.class)).isZero();
  }
  @Test void modelAbstentionDoesNotInventAnAnswer() throws Exception {
    var input=suggestion(observedModel());input.put("fieldRefs",List.of("question_1"));
    when(gateway.suggestMaterials(any())).thenReturn(modelResponse("q0",null));
    suggest(input).andExpect(status().isOk()).andExpect(jsonPath("$.suggestions[0].materialRef").isEmpty()).andExpect(jsonPath("$.suggestions[0].reason").value("MODEL_ABSTAINED"));
  }
  @Test void changedMaterialAfterModelCallRejectsTheSuggestion() throws Exception {
    var input=suggestion(observedModel());input.put("fieldRefs",List.of("question_1"));
    when(gateway.suggestMaterials(any())).thenAnswer(call->{jdbc.update("UPDATE cover_letter SET revision=revision+1 WHERE id=?",document);return modelResponse("q0","r0");});
    suggest(input).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
  }
  @Test void wrongRefsExtraActionsAndMissingResponsesAreRejected() throws Exception {
    var input=suggestion(observedModel());input.put("fieldRefs",List.of("question_1"));
    for(var response:List.of(modelResponse("q0","r9"),modelResponse("q7","r0"),Map.of("contract_version","material-match.v1","model_ref","synthetic","suggestions",List.of()),
        Map.of("contract_version","material-match.v1","model_ref","synthetic","suggestions",List.of(Map.of("field_ref","q0","material_ref","r0","action","submit"))))) {
      when(gateway.suggestMaterials(any())).thenReturn(response);
      suggest(input).andExpect(status().isBadGateway()).andExpect(jsonPath("$.code").value("MATERIAL_SUGGESTION_INVALID"));
    }
  }
  @Test void filePurposeAndTextLengthAreFilteredBeforeModel() throws Exception {
    var observation=observationInput();var text=new HashMap<>(textField());text.put("controlType","TEXTAREA");text.put("maxLength",1);
    var proof=new HashMap<>(fileField());proof.put("filePurpose","GRADUATION");observation.put("fields",List.of(text,proof));
    var obs=body(agent(device,"observations",observation).andExpect(status().isOk()));
    suggest(suggestion(obs)).andExpect(status().isOk()).andExpect(jsonPath("$.modelRef").value("not_called"))
        .andExpect(jsonPath("$.suggestions[0].reason").value("NO_ELIGIBLE_MATERIAL")).andExpect(jsonPath("$.suggestions[1].reason").value("NO_ELIGIBLE_MATERIAL"));
    verify(gateway,never()).suggestMaterials(any());
  }
  @Test void oldObservationWithoutTextControlTypeRequiresRefresh() throws Exception {
    var input=suggestion(observe());input.put("fieldRefs",List.of("question_1"));
    suggest(input).andExpect(status().isOk()).andExpect(jsonPath("$.suggestions[0].reason").value("OBSERVATION_REFRESH_REQUIRED"));
    verify(gateway,never()).suggestMaterials(any());
  }
  @Test void suggestionRequiresCsrfOwnerCurrentObservationAndLimitedFields() throws Exception {
    var input=suggestion(observedModel());
    mvc.perform(post("/api/v1/automation-input/suggestions").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))).andExpect(status().isForbidden());
    input.put("expectedOwnerId","2");suggest(input).andExpect(status().isConflict());input.put("expectedOwnerId","1");
    input.put("fieldRefs",List.of("unobserved"));suggest(input).andExpect(status().isUnprocessableContent());
    input.put("fieldRefs",List.of("question_1"));input.put("observationHash","f".repeat(64));suggest(input).andExpect(status().isConflict());
    verify(gateway,never()).suggestMaterials(any());
  }
}
