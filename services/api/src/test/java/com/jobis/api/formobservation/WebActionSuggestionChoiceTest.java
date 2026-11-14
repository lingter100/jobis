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
  private static WebActionInput.Element file(String ref,Boolean valuePresent) {
    return new WebActionInput.Element(ref,"input","","이력서 및 경력기술서","file",null,valuePresent,null,"",null,false,false,null,
        List.of(),List.of(),null,null,null,null,null,null,null,null,null,null,null);
  }
  private static final String FILE_FEEDBACK="{\"event\":\"validation_feedback\",\"result\":\"independent_file_pending\",\"ref\":\"e7\",\"write_dispatched\":false}";

  @Test void needsUserInputOnPendingFileReviewBecomesUpload() {
    assertThat(WebActionSuggestionService.pendingFileUpload(List.of(file("e7",false)),List.of(FILE_FEEDBACK),"needs_user_input")).isEqualTo("e7");
    // 이미 파일이 있거나, 재검토 요청이 아니거나, 다른 칸이거나, 모델이 다른 행동을 고르면 바꾸지 않는다.
    assertThat(WebActionSuggestionService.pendingFileUpload(List.of(file("e7",true)),List.of(FILE_FEEDBACK),"needs_user_input")).isNull();
    assertThat(WebActionSuggestionService.pendingFileUpload(List.of(file("e7",false)),List.of(FEEDBACK),"needs_user_input")).isNull();
    assertThat(WebActionSuggestionService.pendingFileUpload(List.of(file("e8",false)),List.of(FILE_FEEDBACK),"needs_user_input")).isNull();
    assertThat(WebActionSuggestionService.pendingFileUpload(List.of(file("e7",false)),List.of(FILE_FEEDBACK),"done")).isNull();
    assertThat(WebActionSuggestionService.pendingFileUpload(List.of(radio("e7",true)),List.of(FILE_FEEDBACK),"needs_user_input")).isNull();
  }
  @Test void otherAnswersAndObservationsAreLeftAlone() {
    // 모델이 다른 행동을 골랐거나, 비교 요청이 아니거나, 요소가 여럿이면 바꾸지 않는다.
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e3",true)),List.of(FEEDBACK),"done")).isNull();
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e3",true)),List.of("{\"event\":\"verified_progress\"}"),"needs_user_input")).isNull();
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e4",true)),List.of(FEEDBACK),"needs_user_input")).isNull();
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e3",false)),List.of(FEEDBACK),"needs_user_input")).isNull();
    // 다른 요소가 함께 보여도 직전 안내가 가리킨 선택 하나만 비교한다.
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e3",true),radio("e5",true)),List.of(FEEDBACK),"needs_user_input")).isEqualTo("e3");
    assertThat(WebActionSuggestionService.existingChoiceComparison(List.of(radio("e5",true),radio("e6",false)),List.of(FEEDBACK),"needs_user_input")).isNull();
  }
}
