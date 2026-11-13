package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import jakarta.validation.Validation;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class WebActionInputValidationTest {
  @Test void fullNativeOptionsStayIntactWithinObservedBudget(){
    try(var factory=Validation.buildDefaultValidatorFactory()){
      var json=JsonMapper.builder().build();var validator=factory.getValidator();var field=new HashMap<String,Object>(Map.of("ref","e0","tag","select","role","combobox","name","학교"));
      var options=java.util.stream.IntStream.range(0,256).mapToObj(i->"대학교 "+i).toList();field.put("options",options);field.put("selected",options);field.put("disabledOptions",List.of(255));field.put("accept",List.of("a".repeat(200)));
      assertThat(validator.validate(json.convertValue(field,WebActionInput.Element.class))).isEmpty();
      field.put("options",Collections.nCopies(257,"학교"));assertThat(validator.validate(json.convertValue(field,WebActionInput.Element.class))).isNotEmpty();
      field.put("options",options);field.put("disabledOptions",List.of(256));assertThat(validator.validate(json.convertValue(field,WebActionInput.Element.class))).isNotEmpty();
      field.put("disabledOptions",List.of(255));field.put("accept",List.of("a".repeat(201)));assertThat(validator.validate(json.convertValue(field,WebActionInput.Element.class))).isNotEmpty();
    }
  }
}
