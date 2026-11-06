package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class QuestionSuggestionInputTest {
  Map<String,Object> field(String name,String type){return Map.of("ref","e1","tag","textarea","role","textbox","name",name,"type",type);}
  @Test void obviousFactsCannotBePromotedByModel(){
    for(String label:List.of("이름 *","아이디","Full name:","학교명","회사명"))assertThat(QuestionSuggestionInput.questionTarget(field(label,"text"))).isFalse();
    for(String type:List.of("email","tel","date","number"))assertThat(QuestionSuggestionInput.questionTarget(field("일반 입력",type))).isFalse();
    var observation=Map.<String,Object>of("elements",List.of(field("아이디","text")));
    var action=new LinkedHashMap<String,Object>();action.put("action","done");action.put("element_ref",null);
    assertThatThrownBy(()->QuestionSuggestionInput.validateSuggestion(Map.of("question_refs",List.of("e1"),"next_action",action),observation)).hasMessage("QUESTION_MODEL_RESPONSE_INVALID");
  }
  @Test void narrativeQuestionIsNotExcludedByFactSubstring(){
    for(String text:List.of("학교에서 배운 것을 업무에 어떻게 적용했나요?","전공을 선택한 이유를 설명하세요.","경력과 지원 동기를 작성해 주세요."))
      assertThat(QuestionSuggestionInput.questionTarget(field(text,""))).isTrue();
  }
  @Test void unidentifiedControlsCannotBeSelectedAsQuestions(){
    var unnamed=new LinkedHashMap<>(field("  ",""));unnamed.put("context","\n");
    assertThat(QuestionSuggestionInput.questionTarget(unnamed)).isFalse();
    unnamed.put("context","협업에서 문제를 해결한 경험을 설명하세요.");
    assertThat(QuestionSuggestionInput.questionTarget(unnamed)).isTrue();
  }
}
