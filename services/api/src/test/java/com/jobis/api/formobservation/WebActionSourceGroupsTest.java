package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class WebActionSourceGroupsTest {
  static Map<String,Object> source(String row,String key,String value) {
    return Map.of("kind","profile","rowId",row,"fieldKey",key,"materialRef","profile:"+row+":"+key,
        "label","경력 · 같은 제목 · "+key,"text",value);
  }
  @Test void sameTitlesKeepDistinctRecordsAndAliasesSurviveCandidateFiltering() {
    String a=UUID.randomUUID().toString(),b=UUID.randomUUID().toString();
    var materials=List.of(source(a,"company","private-company-a"),source(b,"company","private-company-b"),
        source(a,"startDate","2020-03-01"),source(b,"startDate","2024-04-02"));
    var groups=new WebActionSourceGroups(materials);String before=FormObservationValidator.canonical(materials);
    assertThat(groups.modelLabel(materials.get(0))).asString().contains("g0");
    assertThat(groups.modelLabel(materials.get(2))).asString().contains("g0");
    assertThat(groups.modelLabel(materials.get(3))).asString().contains("g1");
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","name","입사일"),WebActionInput.Element.class);
    when(gateway.suggestMaterials(any())).thenAnswer(call->{
      var request=(Map<?,?>)call.getArgument(0);var item=(Map<?,?>)((List<?>)request.get("items")).getFirst();
      var candidates=(List<Map<String,Object>>)item.get("candidates");assertThat(candidates).hasSize(2);
      assertThat(candidates).allSatisfy(value->assertThat(value.get("label")).asString().contains("g1"));
      assertThat(FormObservationValidator.canonical(request)).doesNotContain(a,b,"2020-03-01","2024-04-02","private-company");
      return Map.of("contract_version","material-match.v1","suggestions",List.of(Map.of("field_ref","q0","material_ref","r1")));
    });
    assertThat(resolver.select(field,materials,"profile:"+b,value->{})).isEqualTo(materials.get(3));
    assertThat(FormObservationValidator.canonical(materials)).isEqualTo(before);
  }
  @Test void sourceGroupingDoesNotInventProfileIdentityOrBindAnswers() {
    var unknown=Map.<String,Object>of("kind","profile","materialRef","profile:unverified:school","label","학교");
    assertThat(WebActionSourceGroups.recordRef(unknown)).isNull();
    var answer=Map.<String,Object>of("kind","answer","materialRef","answer:original","question","질문","text","unchanged");
    var groups=new WebActionSourceGroups(List.of(answer));var metadata=new HashMap<String,Object>();
    WebActionSourceGroups.describe(answer,metadata);assertThat(metadata).isEmpty();assertThat(groups.modelLabel(answer)).isEqualTo("질문");
  }
  @Test void boundProfileGroupDoesNotRemoveIndependentAnswerCandidates() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var profile=source(UUID.randomUUID().toString(),"company","unchanged-profile");
    var answer=Map.<String,Object>of("kind","answer","materialRef","answer:original","question","질문","text","unchanged-answer");
    var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","textarea","role","textbox","name","경험 답변"),WebActionInput.Element.class);
    when(gateway.suggestMaterials(any())).thenAnswer(call->{
      var item=(Map<?,?>)((List<?>)((Map<?,?>)call.getArgument(0)).get("items")).getFirst();
      var candidates=(List<Map<String,Object>>)item.get("candidates");assertThat(candidates).hasSize(1);
      assertThat(candidates.getFirst().get("kind")).isEqualTo("answer");
      return Map.of("contract_version","material-match.v1","suggestions",List.of(Map.of("field_ref","q0","material_ref","r0")));
    });
    assertThat(resolver.select(field,List.of(profile,answer),"profile:"+UUID.randomUUID(),value->{})).isEqualTo(answer);
  }
}
