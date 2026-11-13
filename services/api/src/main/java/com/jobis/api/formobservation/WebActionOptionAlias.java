package com.jobis.api.formobservation;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;

/**
 * 승인 원문과 사이트 선택지의 표기가 다를 때 쓰는 대응표(2026-11-13 윈스 '성별'·'관계').
 * PC 앱 generic-option-alias.mjs와 같은 묶음을 쓴다. 같은 묶음 안의 표기만 같은 뜻으로 본다.
 */
final class WebActionOptionAlias {
  private WebActionOptionAlias() {}
  private static final List<List<String>> GROUPS=List.of(
      List.of("부","아버지","부친","아빠"),
      List.of("모","어머니","모친","엄마"),
      List.of("조부","할아버지","친조부"),
      List.of("조모","할머니","친조모"),
      List.of("외조부","외할아버지"),
      List.of("외조모","외할머니"),
      List.of("배우자","남편","아내","부인"),
      List.of("자녀","아들","딸"),
      List.of("남","남성","남자","male","m"),
      List.of("여","여성","여자","female","f"),
      List.of("대한민국","한국","대한민국(한국)","korea","south korea","republic of korea"),
      List.of("군필","병역필","필","만기전역","전역"),
      List.of("미필","병역미필"),
      List.of("면제","병역면제"),
      List.of("비대상","해당없음","해당 없음","대상아님","대상 아님"));
  private static String normalize(String value) {
    return Normalizer.normalize(value==null?"":value,Normalizer.Form.NFC).replaceAll("\\s+"," ").strip().toLowerCase(Locale.ROOT);
  }
  /** 원문이 이 선택지 글자와 같은 뜻인가. 정확히 같으면 true, 같은 묶음에 있으면 true. */
  static boolean equivalent(String text,String label) {
    String a=normalize(text),b=normalize(label);
    if(a.isEmpty()||b.isEmpty())return false;
    if(a.equals(b))return true;
    return GROUPS.stream().anyMatch(group->group.stream().anyMatch(item->normalize(item).equals(a))&&group.stream().anyMatch(item->normalize(item).equals(b)));
  }
}
