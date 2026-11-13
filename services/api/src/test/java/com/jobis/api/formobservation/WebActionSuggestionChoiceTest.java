package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class WebActionSuggestionChoiceTest {
  private static WebActionInput.Element radio(String ref,Boolean checked) {
    return new WebActionInput.Element(ref,"button","radio","졸업","button",null,true,null,"학력 1 고등학교 졸업구분",null,false,true,checked,
        List.of(),List.of(),null,null,null,null,null,null,null,null,null,null,null);
  }
  private static final String FEEDBACK="{\"event\":\"validation_feedback\",\"result\":\"existing_choice_requires_comparison\",\"ref\":\"e3\",\"write_dispatched\":false}";

  @Test void needsUserInputOnExistingChoiceReviewBecomesComparison() {
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e3",true)),List.of(FEEDBACK),"needs_user_input")).isEqualTo("e3");
  }
  @Test void otherAnswersAndObservationsAreLeftAlone() {
    // 모델이 다른 행동을 골랐거나, 비교 요청이 아니거나, 요소가 여럿이면 바꾸지 않는다.
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e3",true)),List.of(FEEDBACK),"done")).isNull();
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e3",true)),List.of("{\"event\":\"verified_progress\"}"),"needs_user_input")).isNull();
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e4",true)),List.of(FEEDBACK),"needs_user_input")).isNull();
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e3",false)),List.of(FEEDBACK),"needs_user_input")).isNull();
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e3",true),radio("e5",true)),List.of(FEEDBACK),"needs_user_input")).isNull();
  }
}
