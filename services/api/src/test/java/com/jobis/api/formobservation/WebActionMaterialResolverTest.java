package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class WebActionMaterialResolverTest {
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
