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
      List.of("만기전역","만기제대","만기"),
      List.of("미필","병역미필"),
      List.of("면제","병역면제"),
      List.of("비대상","해당없음","해당 없음","대상아님","대상 아님"),
      // 2026-11-14 윈스 2단계: 입학구분·재직상태·고용형태·고등학교 계열.
      List.of("입학","신입학","신입"),
      List.of("편입","편입학"),
      List.of("퇴사","퇴직"),
      List.of("재직중","재직","재직 중"),
      List.of("정규직","정규"),
      // 2026-11-16 그리팅 다우데이타·캐시워크 '병역구분'(복무 형태).
      List.of("현역병","현역"),List.of("사회복무요원","공익근무요원","공익"),List.of("상근예비역","상근"),
      List.of("인문","인문계","문과","인문계열"),
      List.of("자연","자연계","이과","자연계열","자연과학계열"),
      // 2026-11-14 그리팅 다우데이타: 전공계열·지원경로.
      List.of("공학","공학계","공학계열"),List.of("사회","사회계","사회계열"),List.of("교육","교육계","교육계열"),List.of("예체능","예체능계","예체능계열"),
      List.of("채용 홈페이지","회사 채용사이트 (자사 홈페이지)","자사 홈페이지","회사 홈페이지","당사 홈페이지","채용사이트","채용 사이트","홈페이지"));
  private static String normalize(String value) {
    return Normalizer.normalize(value==null?"":value,Normalizer.Form.NFC).replaceAll("\\s+","").toLowerCase(Locale.ROOT); // 띄어쓰기는 비교하지 않는다(PC 대응표와 같다)
  }
  /** 원문이 이 선택지 글자와 같은 뜻인가. 정확히 같으면 true, 같은 묶음에 있으면 true. */
  static boolean equivalent(String text,String label) {
    String a=normalize(text),b=normalize(label);
    if(a.isEmpty()||b.isEmpty())return false;
    if(a.equals(b))return true;
    return GROUPS.stream().anyMatch(group->group.stream().anyMatch(item->normalize(item).equals(a))&&group.stream().anyMatch(item->normalize(item).equals(b)));
  }
}
