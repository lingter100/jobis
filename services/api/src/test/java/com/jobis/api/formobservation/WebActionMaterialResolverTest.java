package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class WebActionMaterialResolverTest {
  @Test void missingSourceIsDifferentFromLengthConflictOrUncertainModel() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","name","성명","max_length",2),WebActionInput.Element.class);
    assertThatThrownBy(()->resolver.select(field,List.of())).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    var original=Map.<String,Object>of("kind","profile","materialRef","profile:row:name","label","성명","text","합성원문");
    assertThatThrownBy(()->resolver.select(field,List.of(original))).hasMessage("WEB_ACTION_MATERIAL_CONSTRAINT_MISMATCH");
    verifyNoInteractions(gateway);
    var shorter=new HashMap<>(original);shorter.put("text","합성");
    var unknown=new HashMap<String,Object>();unknown.put("field_ref","q0");unknown.put("material_ref",null);
    when(gateway.suggestMaterials(any())).thenReturn(Map.of("contract_version","material-match.v1","suggestions",List.of(unknown)));
    assertThatThrownBy(()->resolver.select(field,List.of(shorter))).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
  }
  @Test void textareaIncludesProfileAndAnswerWithoutSendingTheirText() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","textarea","role","textbox","name","담당 업무"),WebActionInput.Element.class);
    var profile=Map.<String,Object>of("kind","profile","materialRef","profile:row:work","label","담당 업무","text","private-profile");
    var answer=Map.<String,Object>of("kind","answer","materialRef","answer:doc:item","question","질문","text","private-answer");
    when(gateway.suggestMaterials(any())).thenAnswer(call->{
      var request=(Map<?,?>)call.getArgument(0);String canonical=FormObservationValidator.canonical(request);
      assertThat(canonical).contains("profile","answer").doesNotContain("private-profile","private-answer");
      return Map.of("contract_version","material-match.v1","suggestions",List.of(Map.of("field_ref","q0","material_ref","r0")));
    });
    assertThat(resolver.select(field,List.of(profile,answer))).isEqualTo(profile);
  }
}
