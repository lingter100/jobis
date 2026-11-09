package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class WebActionSourceFieldTest {
  final JsonMapper json=new JsonMapper();
  WebActionInput.Element element(String ref,String tag,String type,String role,boolean occupied) {
    return json.convertValue(Map.of("ref",ref,"tag",tag,"type",type,"role",role,"name","선택 항목","valuePresent",occupied),WebActionInput.Element.class);
  }
  WebActionSourceInput.Group group(List<WebActionSourceInput.OccupiedGroup> others) {
    return new WebActionSourceInput.Group("source-group-observation.v1","a".repeat(64),List.of("e0","e1"),"학력",List.of(),
        new WebActionSourceInput.Repeat("sibling_structure",null),new WebActionSourceInput.Order("unknown",List.of()),List.of(),new WebActionSourceInput.Coverage(true,List.of()),others);
  }
  @Test void customChoiceButtonsAreFieldsInCurrentAndPreservedRows() {
    for(String role:List.of("radio","checkbox","combobox")) {
      var fields=List.of(element("e0","input","text","textbox",false),element("e1","button","button",role,false),
          element("e2","input","text","textbox",false),element("e3","button","button",role,true));
      var observation=new WebActionSuggestionService.BoundObservation("b".repeat(64),fields,new WebActionInput.Proposal("fill","e0"));
      var group=group(List.of(new WebActionSourceInput.OccupiedGroup("c".repeat(64),List.of("e2","e3"))));
      assertThat(WebActionSourceAllocator.fields(group,observation)).hasSize(2);
      assertThat(WebActionSourceAllocator.otherOccupiedFields(group,observation)).hasSize(1);
    }
  }
  @Test void ordinaryButtonsSubmitAndSensitiveInputsDoNotBecomeFieldsFromRoleAlone() {
    for(var item:List.of(element("e1","button","button","button",false),element("e1","button","submit","combobox",false),
        element("e1","input","password","textbox",false),element("e1","input","file","combobox",false),
        element("e1","input","button","radio",false),element("e1","button","button","textbox",false))) {
      var observation=new WebActionSuggestionService.BoundObservation("b".repeat(64),List.of(element("e0","input","text","textbox",false),item),new WebActionInput.Proposal("fill","e0"));
      assertThatThrownBy(()->WebActionSourceAllocator.fields(group(List.of()),observation)).isInstanceOf(FormWorkspaceService.Failure.class);
    }
  }
}
